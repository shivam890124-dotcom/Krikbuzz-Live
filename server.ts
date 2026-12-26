import 'dotenv/config';
import crypto from 'crypto';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { and, asc, desc, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import {
  balls,
  chatMessages,
  innings,
  matches,
  moderationEvents,
  predictionResults,
  predictions,
  users,
} from './src/db/schema.ts';
import {
  attachOptionalAuth,
  hasAnyLocalAdmin,
  hashPassword,
  requireAdmin,
  requireAuth,
  signSessionToken,
  verifyPassword,
  type AuthRequest,
} from './src/server/auth.ts';
import {
  createCustomMatch,
  ensureDemoMatchSeeded,
  generateNextBall,
  getMatchDetail,
  getSimulatorStatuses,
  resetMatch,
  startMatchSimulatorLoop,
  stopMatchSimulatorLoop,
} from './src/server/simulator.ts';
import { answerMatchQuestion, moderateChatMessage } from './src/server/gemini.ts';
import { formatOvers, round2 } from './src/server/scoreboard.ts';
import { attachWebSocketServer, broadcastToMatch, getWsStats } from './src/server/ws.ts';
import type { LeaderboardEntry, MatchSummaryItem, PredictionBucket, UserRole } from './src/types/cricket.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env['PORT'] || '3000', 10);
const IS_PROD = process.env['NODE_ENV'] === 'production';

// In-memory sliding window rate limiter: max 5 chat messages per user per 10 seconds.
const CHAT_RATE_LIMIT_MAX = 5;
const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;
const chatTimestamps = new Map<number, number[]>();

function checkChatRateLimit(userId: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const prev = (chatTimestamps.get(userId) ?? []).filter((ts) => now - ts < CHAT_RATE_LIMIT_WINDOW_MS);
  if (prev.length >= CHAT_RATE_LIMIT_MAX) {
    const oldest = prev[0];
    const retryAfterSec = Math.max(1, Math.ceil((CHAT_RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000));
    chatTimestamps.set(userId, prev);
    return { allowed: false, retryAfterSec };
  }
  prev.push(now);
  chatTimestamps.set(userId, prev);
  return { allowed: true, retryAfterSec: 0 };
}

const signupSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(6).max(128),
  displayName: z.string().min(2).max(48).optional(),
});

const loginSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(1).max(128),
});

const predictionSchema = z.object({
  bucket: z.enum(['0-5', '6-10', '11+']),
  inningsNumber: z.number().int().min(1).max(2).optional(),
  overNumber: z.number().int().min(0).max(50).optional(),
});

const chatSchema = z.object({
  message: z.string().trim().min(1).max(400),
});

const askSchema = z.object({
  question: z.string().trim().min(2).max(300),
});

const simulateSchema = z
  .object({
    action: z.enum(['step', 'start', 'stop', 'reset', 'set_interval']).optional(),
    intervalMs: z.number().int().min(1500).max(15000).optional(),
  })
  .optional();

const createMatchSchema = z.object({
  id: z.string().min(2).max(40),
  title: z.string().min(3).max(120),
  series: z.string().max(120).optional(),
  venue: z.string().min(2).max(120),
  teamA: z.string().min(2).max(60),
  teamAShort: z.string().min(2).max(5),
  teamB: z.string().min(2).max(60),
  teamBShort: z.string().min(2).max(5),
  oversLimit: z.number().int().min(2).max(50).optional(),
  startSimulator: z.boolean().optional(),
});

const updateMatchSchema = z.object({
  status: z.enum(['upcoming', 'live', 'completed']).optional(),
  venue: z.string().min(2).max(120).optional(),
  title: z.string().min(3).max(120).optional(),
  simulatorRunning: z.boolean().optional(),
});

const claimAdminSchema = z.object({
  passcode: z.string().min(1).max(128).optional(),
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // ==========================================
  // 1. HEALTH CHECK (Strict Contract)
  // ==========================================
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  // ==========================================
  // 2. AUTHENTICATION ENDPOINTS
  // ==========================================
  app.post('/api/auth/signup', async (req: Request, res: Response) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid email and password (minimum 6 characters).' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();
    const displayName = (parsed.data.displayName || email.split('@')[0] || 'Cricket Fan').trim().slice(0, 48);

    try {
      const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
      if (existing[0]) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const uid = `local_${crypto.randomUUID()}`;
      const passwordHash = hashPassword(parsed.data.password);
      const role: UserRole = 'fan';

      const [created] = await db
        .insert(users)
        .values({ uid, email, displayName, passwordHash, role })
        .returning();

      const token = signSessionToken({
        id: created.id,
        uid: created.uid,
        email: created.email,
        role: created.role as UserRole,
      });

      res.status(201).json({
        token,
        user: {
          id: created.id,
          uid: created.uid,
          email: created.email,
          displayName: created.displayName,
          role: created.role,
          createdAt: created.createdAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Signup failed:', error);
      res.status(500).json({ error: 'Unable to create account right now.' });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email and password.' });
      return;
    }

    const email = parsed.data.email.trim().toLowerCase();

    try {
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!user || !user.passwordHash) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      if (!verifyPassword(parsed.data.password, user.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const token = signSessionToken({
        id: user.id,
        uid: user.uid,
        email: user.email,
        role: user.role as UserRole,
      });

      res.json({
        token,
        user: {
          id: user.id,
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          role: user.role,
          createdAt: user.createdAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Login failed:', error);
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const adminExists = await hasAnyLocalAdmin();
      const passcodeConfigured = Boolean(process.env['ADMIN_PASSCODE']?.trim());
      res.json({
        user: req.authUser,
        canClaimAdmin: req.authUser?.role !== 'admin' && (!adminExists || passcodeConfigured),
      });
    } catch (error) {
      console.error('Auth me check failed:', error);
      res.status(500).json({ error: 'Unable to verify session.' });
    }
  });

  app.post('/api/auth/firebase-sync', requireAuth, (req: AuthRequest, res: Response) => {
    res.json({ user: req.authUser });
  });

  app.post('/api/auth/claim-admin', requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = claimAdminSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request.' });
      return;
    }

    try {
      const envPasscode = process.env['ADMIN_PASSCODE']?.trim();
      const adminExists = await hasAnyLocalAdmin();

      if (envPasscode) {
        const provided = parsed.data.passcode?.trim() ?? '';
        const providedBuf = Buffer.from(provided);
        const expectedBuf = Buffer.from(envPasscode);
        if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
          res.status(403).json({ error: 'Invalid admin passcode.' });
          return;
        }
      } else if (adminExists && req.authUser?.role !== 'admin') {
        res.status(403).json({
          error: 'An admin account is already configured. Set ADMIN_PASSCODE or sign in with the admin account.',
        });
        return;
      }

      const [updated] = await db
        .update(users)
        .set({ role: 'admin' })
        .where(eq(users.id, req.authUser!.id))
        .returning();

      const token = signSessionToken({
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        role: 'admin',
      });

      res.json({
        token,
        user: {
          id: updated.id,
          uid: updated.uid,
          email: updated.email,
          displayName: updated.displayName,
          role: updated.role,
          createdAt: updated.createdAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Claim admin failed:', error);
      res.status(500).json({ error: 'Unable to update admin role.' });
    }
  });

  // ==========================================
  // 3. MATCHES & DELIVERIES (Strict Contract)
  // ==========================================
  app.get('/api/matches', async (_req: Request, res: Response) => {
    try {
      const matchRows = await db.select().from(matches).orderBy(asc(matches.createdAt));
      const innRows = await db.select().from(innings);
      const seqRows = await db
        .select({
          matchId: balls.matchId,
          maxSeq: sql<number>`COALESCE(MAX(${balls.seq}), 0)::int`,
        })
        .from(balls)
        .groupBy(balls.matchId);
      const seqMap = new Map(seqRows.map((r) => [r.matchId, r.maxSeq]));

      const summaries: MatchSummaryItem[] = matchRows.map((m) => {
        const activeInn =
          innRows.find((i) => i.matchId === m.id && i.inningsNumber === m.currentInnings) ??
          innRows.find((i) => i.matchId === m.id);
        const legal = activeInn?.legalBalls ?? 0;
        const runs = activeInn?.totalRuns ?? 0;
        return {
          id: m.id,
          title: m.title,
          series: m.series,
          format: m.format,
          venue: m.venue,
          teamA: m.teamA,
          teamAShort: m.teamAShort,
          teamB: m.teamB,
          teamBShort: m.teamBShort,
          status: m.status as MatchSummaryItem['status'],
          currentInnings: m.currentInnings,
          simulatorRunning: m.simulatorRunning,
          oversLimit: m.oversLimit,
          scoreSummary: {
            battingTeam: activeInn?.battingTeam ?? m.teamA,
            runs,
            wickets: activeInn?.wickets ?? 0,
            overs: formatOvers(legal),
            runRate: legal > 0 ? round2((runs / legal) * 6) : 0,
            latestSeq: seqMap.get(m.id) ?? 0,
          },
        };
      });

      res.json({ matches: summaries });
    } catch (error) {
      console.error('Failed to list matches:', error);
      res.status(500).json({ error: 'Failed to load matches.' });
    }
  });

  app.get('/api/matches/:id', async (req: Request, res: Response) => {
    try {
      const matchId = req.params.id;
      const detail = await getMatchDetail(matchId);
      if (!detail) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      res.json(detail);
    } catch (error) {
      console.error('Failed to get match detail:', error);
      res.status(500).json({ error: 'Failed to load match details.' });
    }
  });

  app.get('/api/matches/:id/balls', async (req: Request, res: Response) => {
    try {
      const matchId = req.params.id;
      const sinceRaw = typeof req.query.since === 'string' ? req.query.since : '0';
      const since = Number.parseInt(sinceRaw, 10);
      const safeSince = Number.isFinite(since) && since >= 0 ? since : 0;

      const limitRaw = typeof req.query.limit === 'string' ? req.query.limit : '250';
      const limit = Math.min(500, Math.max(1, Number.parseInt(limitRaw, 10) || 250));

      const rows = await db
        .select()
        .from(balls)
        .where(and(eq(balls.matchId, matchId), gt(balls.seq, safeSince)))
        .orderBy(asc(balls.seq))
        .limit(limit);

      res.json({
        matchId,
        since: safeSince,
        balls: rows.map((r) => ({
          ...r,
          commentarySource: r.commentarySource === 'gemini' ? 'gemini' : 'fallback',
          createdAt: r.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      console.error('Failed to fetch balls:', error);
      res.status(500).json({ error: 'Failed to load deliveries.' });
    }
  });

  // ==========================================
  // 4. PREDICTIONS & LEADERBOARD (Strict Contract)
  // ==========================================
  app.get('/api/matches/:id/predictions/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const matchId = req.params.id;
      const userId = req.authUser!.id;

      const predRows = await db
        .select()
        .from(predictions)
        .where(and(eq(predictions.matchId, matchId), eq(predictions.userId, userId)))
        .orderBy(desc(predictions.createdAt));

      const resultRows = await db
        .select()
        .from(predictionResults)
        .where(and(eq(predictionResults.matchId, matchId), eq(predictionResults.userId, userId)));
      const resultMap = new Map(resultRows.map((r) => [r.predictionId, r]));

      const items = predRows.map((p) => {
        const resRow = resultMap.get(p.id);
        return {
          id: p.id,
          matchId: p.matchId,
          inningsNumber: p.inningsNumber,
          overNumber: p.overNumber,
          displayOver: p.overNumber + 1,
          userId: p.userId,
          userDisplayName: p.userDisplayName,
          bucket: p.bucket as PredictionBucket,
          status: p.status as 'open' | 'locked' | 'settled',
          createdAt: p.createdAt.toISOString(),
          result: resRow
            ? {
                actualRuns: resRow.actualRuns,
                actualBucket: resRow.actualBucket as PredictionBucket,
                points: resRow.points,
                outcome: resRow.outcome as 'exact' | 'adjacent' | 'miss',
                settledAt: resRow.settledAt.toISOString(),
              }
            : null,
        };
      });

      res.json({ predictions: items });
    } catch (error) {
      console.error('Failed to fetch user predictions:', error);
      res.status(500).json({ error: 'Failed to load predictions.' });
    }
  });

  app.post('/api/matches/:id/predictions', requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please choose a valid run bucket: 0-5, 6-10, or 11+.' });
      return;
    }

    const matchId = req.params.id;
    const user = req.authUser!;

    try {
      const detail = await getMatchDetail(matchId);
      if (!detail) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      if (detail.match.status !== 'live') {
        res.status(409).json({ error: 'Predictions are closed because this match is not live.' });
        return;
      }

      const activeInn = detail.activeInnings;
      if (!activeInn) {
        res.status(409).json({ error: 'Match innings not initialized.' });
        return;
      }

      const targetInnings = parsed.data.inningsNumber ?? detail.match.currentInnings;
      const currentOver = Math.floor(activeInn.legalBalls / 6);
      const targetOver = parsed.data.overNumber ?? detail.predictionWindow.targetOverNumber;

      if (targetInnings !== detail.match.currentInnings) {
        res.status(409).json({ error: 'You can only predict overs in the active innings.' });
        return;
      }

      if (targetOver >= detail.match.oversLimit) {
        res.status(400).json({ error: `Over number must be under ${detail.match.oversLimit}.` });
        return;
      }

      // Enforce lock at over start: reject if first ball of targetOver has already been bowled.
      const existingBallsInOver = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(balls)
        .where(
          and(
            eq(balls.matchId, matchId),
            eq(balls.inningsNumber, targetInnings),
            eq(balls.overNumber, targetOver),
          ),
        );
      if (targetOver < currentOver || (existingBallsInOver[0]?.count ?? 0) > 0) {
        res.status(409).json({
          error: `Predictions for Over ${targetOver + 1} are locked because that over has already started.`,
        });
        return;
      }

      // Enforce one prediction per user per innings per over
      const existing = await db
        .select({ id: predictions.id })
        .from(predictions)
        .where(
          and(
            eq(predictions.matchId, matchId),
            eq(predictions.inningsNumber, targetInnings),
            eq(predictions.overNumber, targetOver),
            eq(predictions.userId, user.id),
          ),
        )
        .limit(1);

      if (existing[0]) {
        res.status(409).json({
          error: `You already placed a prediction for Innings ${targetInnings}, Over ${targetOver + 1}.`,
        });
        return;
      }

      const [created] = await db
        .insert(predictions)
        .values({
          matchId,
          inningsNumber: targetInnings,
          overNumber: targetOver,
          userId: user.id,
          userDisplayName: user.displayName,
          bucket: parsed.data.bucket,
          status: 'open',
        })
        .returning();

      res.status(201).json({
        prediction: {
          ...created,
          displayOver: created.overNumber + 1,
          createdAt: created.createdAt.toISOString(),
        },
      });
    } catch (error: unknown) {
      const pgCode = (error as { code?: string; cause?: { code?: string } })?.code || (error as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({ error: 'Duplicate prediction blocked for this over.' });
        return;
      }
      console.error('Prediction submit error:', error);
      res.status(500).json({ error: 'Failed to save prediction.' });
    }
  });

  app.get('/api/matches/:id/leaderboard', async (req: Request, res: Response) => {
    try {
      const matchId = req.params.id;
      const rows = await db
        .select({
          userId: predictionResults.userId,
          displayName: predictionResults.userDisplayName,
          totalPoints: sql<number>`COALESCE(SUM(${predictionResults.points}), 0)::int`,
          predictionsCount: sql<number>`COUNT(*)::int`,
          exactHits: sql<number>`SUM(CASE WHEN ${predictionResults.outcome} = 'exact' THEN 1 ELSE 0 END)::int`,
          adjacentHits: sql<number>`SUM(CASE WHEN ${predictionResults.outcome} = 'adjacent' THEN 1 ELSE 0 END)::int`,
          misses: sql<number>`SUM(CASE WHEN ${predictionResults.outcome} = 'miss' THEN 1 ELSE 0 END)::int`,
        })
        .from(predictionResults)
        .where(eq(predictionResults.matchId, matchId))
        .groupBy(predictionResults.userId, predictionResults.userDisplayName)
        .orderBy(desc(sql`SUM(${predictionResults.points})`), desc(sql`SUM(CASE WHEN ${predictionResults.outcome} = 'exact' THEN 1 ELSE 0 END)`));

      const leaderboard: LeaderboardEntry[] = rows.map((r, idx) => ({
        rank: idx + 1,
        userId: r.userId,
        displayName: r.displayName,
        totalPoints: r.totalPoints,
        predictionsCount: r.predictionsCount,
        exactHits: r.exactHits,
        adjacentHits: r.adjacentHits,
        misses: r.misses,
        accuracyPercent:
          r.predictionsCount > 0 ? round2((r.exactHits / r.predictionsCount) * 100) : 0,
      }));

      res.json({ matchId, leaderboard });
    } catch (error) {
      console.error('Failed to fetch leaderboard:', error);
      res.status(500).json({ error: 'Failed to load leaderboard.' });
    }
  });

  // ==========================================
  // 5. FAN CHAT (Rate Limit 429 + AI Mod 422)
  // ==========================================
  app.get('/api/matches/:id/chat', async (req: Request, res: Response) => {
    try {
      const matchId = req.params.id;
      const rows = await db
        .select()
        .from(chatMessages)
        .where(and(eq(chatMessages.matchId, matchId), eq(chatMessages.moderationStatus, 'approved')))
        .orderBy(desc(chatMessages.createdAt))
        .limit(80);

      res.json({
        messages: rows.reverse().map((m) => ({
          id: m.id,
          matchId: m.matchId,
          userId: m.userId,
          userDisplayName: m.userDisplayName,
          userRole: m.userRole,
          message: m.message,
          moderationStatus: m.moderationStatus,
          createdAt: m.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      console.error('Failed to fetch chat:', error);
      res.status(500).json({ error: 'Failed to load fan chat.' });
    }
  });

  app.post('/api/matches/:id/chat', requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Message must be between 1 and 400 characters.' });
      return;
    }

    const matchId = req.params.id;
    const user = req.authUser!;

    // 1. Sliding window rate limit: max 5 messages per user per 10 seconds -> HTTP 429
    const rate = checkChatRateLimit(user.id);
    if (!rate.allowed) {
      await db
        .insert(moderationEvents)
        .values({
          matchId,
          userId: user.id,
          userDisplayName: user.displayName,
          messagePreview: parsed.data.message.slice(0, 100),
          status: 'blocked',
          reason: `Rate limit exceeded (max 5 msgs / 10s). Retry in ${rate.retryAfterSec}s.`,
          source: 'rate_limit',
        })
        .catch(() => {});

      res.status(429).json({
        error: `Rate limit exceeded: maximum 5 messages per 10 seconds. Please wait ${rate.retryAfterSec}s.`,
        retryAfterSec: rate.retryAfterSec,
      });
      return;
    }

    try {
      const [m] = await db.select({ id: matches.id }).from(matches).where(eq(matches.id, matchId)).limit(1);
      if (!m) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      // 2. AI + rule-based moderation -> HTTP 422 (never publish rejected messages!)
      const mod = await moderateChatMessage(parsed.data.message);
      if (!mod.allowed) {
        await db
          .insert(moderationEvents)
          .values({
            matchId,
            userId: user.id,
            userDisplayName: user.displayName,
            messagePreview: parsed.data.message.slice(0, 120),
            status: 'blocked',
            reason: mod.reason,
            source: mod.source,
          })
          .catch(() => {});

        res.status(422).json({
          error: `Message blocked by moderation: ${mod.reason}`,
          reason: mod.reason,
        });
        return;
      }

      const [saved] = await db
        .insert(chatMessages)
        .values({
          matchId,
          userId: user.id,
          userDisplayName: user.displayName,
          userRole: user.role,
          message: parsed.data.message,
          moderationStatus: 'approved',
          moderationReason: mod.reason,
        })
        .returning();

      const payload = {
        id: saved.id,
        matchId: saved.matchId,
        userId: saved.userId,
        userDisplayName: saved.userDisplayName,
        userRole: saved.userRole as UserRole,
        message: saved.message,
        moderationStatus: saved.moderationStatus,
        createdAt: saved.createdAt.toISOString(),
      };

      broadcastToMatch(matchId, {
        type: 'chat_message',
        data: payload,
      });

      res.status(201).json({ message: payload });
    } catch (error) {
      console.error('Chat post failed:', error);
      res.status(500).json({ error: 'Unable to publish message right now.' });
    }
  });

  // ==========================================
  // 6. ASK THE MATCH AI (Grounded Gemini)
  // ==========================================
  app.post('/api/matches/:id/ask', attachOptionalAuth, async (req: Request, res: Response) => {
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please ask a question between 2 and 300 characters.' });
      return;
    }

    try {
      const detail = await getMatchDetail(req.params.id);
      if (!detail) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      const response = await answerMatchQuestion({
        question: parsed.data.question,
        match: detail.match,
        inningsList: detail.innings,
        activeInnings: detail.activeInnings,
      });

      res.json(response);
    } catch (error) {
      console.error('Ask the Match error:', error);
      res.status(500).json({ error: 'Unable to analyze match statistics right now.' });
    }
  });

  // ==========================================
  // 7. SIMULATOR & ADMIN CONTROLS (Admin Auth)
  // ==========================================
  app.post('/api/matches/:id/simulate', requireAdmin, async (req: AuthRequest, res: Response) => {
    const parsed = simulateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid simulation control payload.' });
      return;
    }

    const matchId = req.params.id;
    const action = parsed.data?.action ?? 'step';

    try {
      const [existing] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      if (action === 'start') {
        const intervalMs = parsed.data?.intervalMs ?? existing.simulatorIntervalMs ?? 3000;
        await db
          .update(matches)
          .set({ simulatorRunning: true, simulatorIntervalMs: intervalMs, updatedAt: new Date() })
          .where(eq(matches.id, matchId));
        startMatchSimulatorLoop(matchId, intervalMs);
        res.json({ status: 'started', matchId, intervalMs });
        return;
      }

      if (action === 'stop') {
        await db
          .update(matches)
          .set({ simulatorRunning: false, updatedAt: new Date() })
          .where(eq(matches.id, matchId));
        stopMatchSimulatorLoop(matchId);
        res.json({ status: 'stopped', matchId });
        return;
      }

      if (action === 'set_interval') {
        const intervalMs = Math.max(1500, Math.min(15000, parsed.data?.intervalMs ?? 3000));
        await db
          .update(matches)
          .set({ simulatorIntervalMs: intervalMs, updatedAt: new Date() })
          .where(eq(matches.id, matchId));
        if (existing.simulatorRunning) {
          startMatchSimulatorLoop(matchId, intervalMs);
        }
        res.json({ status: 'updated', matchId, intervalMs });
        return;
      }

      if (action === 'reset') {
        await resetMatch(matchId);
        res.json({ status: 'reset', matchId });
        return;
      }

      // Default: step 1 delivery immediately
      const ball = await generateNextBall(matchId);
      if (!ball) {
        res.status(409).json({ error: 'Could not generate delivery (match may be completed or busy).' });
        return;
      }
      res.status(201).json({ status: 'simulated', ball });
    } catch (error) {
      console.error('Simulate endpoint error:', error);
      res.status(500).json({ error: 'Simulation command failed.' });
    }
  });

  app.post('/api/admin/matches', requireAdmin, async (req: AuthRequest, res: Response) => {
    const parsed = createMatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide valid match title, teams, venue, and ID.' });
      return;
    }

    try {
      const created = await createCustomMatch(parsed.data);
      res.status(201).json({ match: created });
    } catch (error: unknown) {
      const pgCode = (error as { code?: string; cause?: { code?: string } })?.code || (error as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        res.status(409).json({ error: 'A match with this ID already exists.' });
        return;
      }
      console.error('Create match failed:', error);
      res.status(500).json({ error: 'Failed to create match.' });
    }
  });

  app.patch('/api/admin/matches/:id', requireAdmin, async (req: AuthRequest, res: Response) => {
    const parsed = updateMatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid match update payload.' });
      return;
    }

    const matchId = req.params.id;
    try {
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (parsed.data.status !== undefined) updates['status'] = parsed.data.status;
      if (parsed.data.venue !== undefined) updates['venue'] = parsed.data.venue;
      if (parsed.data.title !== undefined) updates['title'] = parsed.data.title;
      if (parsed.data.simulatorRunning !== undefined) updates['simulatorRunning'] = parsed.data.simulatorRunning;

      const [updated] = await db
        .update(matches)
        .set(updates)
        .where(eq(matches.id, matchId))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      if (parsed.data.simulatorRunning === true) {
        startMatchSimulatorLoop(matchId, updated.simulatorIntervalMs);
      } else if (parsed.data.simulatorRunning === false) {
        stopMatchSimulatorLoop(matchId);
      }

      res.json({ match: updated });
    } catch (error) {
      console.error('Update match failed:', error);
      res.status(500).json({ error: 'Failed to update match.' });
    }
  });

  app.get('/api/admin/monitoring', requireAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const wsStats = getWsStats();
      const [modEvents, simulators] = await Promise.all([
        db
          .select()
          .from(moderationEvents)
          .orderBy(desc(moderationEvents.createdAt))
          .limit(40),
        getSimulatorStatuses(),
      ]);

      res.json({
        ...wsStats,
        moderationEvents: modEvents.map((e) => ({
          ...e,
          createdAt: e.createdAt.toISOString(),
        })),
        simulators,
      });
    } catch (error) {
      console.error('Admin monitoring fetch failed:', error);
      res.status(500).json({ error: 'Failed to load monitoring data.' });
    }
  });

  // ==========================================
  // 8. VITE MIDDLEWARE / PRODUCTION STATIC
  // ==========================================
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  attachWebSocketServer(httpServer);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KRIKBUZZ LIVE server listening on http://0.0.0.0:${PORT}`);

    // Seed always-live demo match asynchronously after boot (no eager module-load DB probe)
    setTimeout(() => {
      void ensureDemoMatchSeeded().catch((err) => {
        console.error('Demo match seeding warning:', err instanceof Error ? err.message : err);
      });
    }, 1200);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
