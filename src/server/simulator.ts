import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  balls,
  innings,
  matches,
  players,
  predictionResults,
  predictions,
} from '../db/schema.ts';
import type { BallRecord, InningsScoreboard, MatchDetailResponse, MatchRecord, PredictionBucket } from '../types/cricket.ts';
import { computeInningsScoreboard, formatOvers, scorePrediction } from './scoreboard.ts';
import { generateAiCommentary, generateFallbackCommentary } from './gemini.ts';
import { broadcastBall, broadcastToMatch } from './ws.ts';

const TEAM_A_PLAYERS = [
  { name: 'Aarav Sharma', role: 'batter', order: 1 },
  { name: 'Rohan Kulkarni', role: 'keeper', order: 2 },
  { name: 'Devansh Nair', role: 'batter', order: 3 },
  { name: 'Kabir Malhotra', role: 'all-rounder', order: 4 },
  { name: 'Vihaan Reddy', role: 'batter', order: 5 },
  { name: 'Siddharth Iyer', role: 'all-rounder', order: 6 },
  { name: 'Karan Bedi', role: 'all-rounder', order: 7 },
  { name: 'Pranav Deshmukh', role: 'bowler', order: 8 },
  { name: 'Arjun Rawat', role: 'bowler', order: 9 },
  { name: 'Nikhil Verma', role: 'bowler', order: 10 },
  { name: 'Ishaan Joshi', role: 'bowler', order: 11 },
];

const TEAM_B_PLAYERS = [
  { name: 'Liam Mercer', role: 'batter', order: 1 },
  { name: 'Benji Hayes', role: 'keeper', order: 2 },
  { name: 'Noah Bennett', role: 'batter', order: 3 },
  { name: 'Callum Reid', role: 'all-rounder', order: 4 },
  { name: 'Dylan Brooks', role: 'batter', order: 5 },
  { name: 'Toby Gallagher', role: 'all-rounder', order: 6 },
  { name: 'Samir Patel', role: 'all-rounder', order: 7 },
  { name: 'Owen Foster', role: 'bowler', order: 8 },
  { name: 'Ethan Clarke', role: 'bowler', order: 9 },
  { name: 'Harry Walsh', role: 'bowler', order: 10 },
  { name: 'Max Turner', role: 'bowler', order: 11 },
];

const MATCH_TIMERS = new Map<string, NodeJS.Timeout>();
const STEP_IN_FLIGHT = new Set<string>();

function mapBallRow(row: typeof balls.$inferSelect): BallRecord {
  return {
    id: row.id,
    matchId: row.matchId,
    inningsNumber: row.inningsNumber,
    seq: row.seq,
    overNumber: row.overNumber,
    ballInOver: row.ballInOver,
    legalBall: row.legalBall,
    batterName: row.batterName,
    nonStrikerName: row.nonStrikerName,
    bowlerName: row.bowlerName,
    runsOffBat: row.runsOffBat,
    extras: row.extras,
    extraType: row.extraType,
    totalRuns: row.totalRuns,
    isWicket: row.isWicket,
    wicketType: row.wicketType,
    dismissedPlayer: row.dismissedPlayer,
    isFour: row.isFour,
    isSix: row.isSix,
    eventLabel: row.eventLabel,
    commentary: row.commentary,
    commentarySource: row.commentarySource === 'gemini' ? 'gemini' : 'fallback',
    createdAt: row.createdAt.toISOString(),
  };
}

export async function ensureDemoMatchSeeded(): Promise<void> {
  const existing = await db.select().from(matches).where(eq(matches.id, 'demo')).limit(1);
  if (existing[0]) {
    // Sync timer state from DB
    if (existing[0].simulatorRunning && existing[0].status === 'live') {
      startMatchSimulatorLoop('demo', existing[0].simulatorIntervalMs);
    }
    return;
  }

  await db.transaction(async (tx) => {
    await tx
      .insert(matches)
      .values({
        id: 'demo',
        title: 'Mumbai Mavericks vs Melbourne Strikers',
        series: 'KrikBuzz Premier T20 · Match 14',
        format: 'T20',
        venue: 'Wankhede Floodlit Arena, Mumbai',
        teamA: 'Mumbai Mavericks',
        teamAShort: 'MUM',
        teamB: 'Melbourne Strikers',
        teamBShort: 'MEL',
        oversLimit: 20,
        status: 'live',
        currentInnings: 1,
        simulatorRunning: true,
        simulatorIntervalMs: 3000,
        tossInfo: 'Mumbai Mavericks won the toss and elected to bat first.',
      })
      .onConflictDoNothing();

    await tx
      .insert(innings)
      .values([
        {
          matchId: 'demo',
          inningsNumber: 1,
          battingTeam: 'Mumbai Mavericks',
          bowlingTeam: 'Melbourne Strikers',
          status: 'in_progress',
        },
        {
          matchId: 'demo',
          inningsNumber: 2,
          battingTeam: 'Melbourne Strikers',
          bowlingTeam: 'Mumbai Mavericks',
          status: 'in_progress',
        },
      ])
      .onConflictDoNothing();

    const playerValues = [
      ...TEAM_A_PLAYERS.map((p) => ({
        matchId: 'demo',
        team: 'Mumbai Mavericks',
        name: p.name,
        role: p.role,
        battingOrder: p.order,
      })),
      ...TEAM_B_PLAYERS.map((p) => ({
        matchId: 'demo',
        team: 'Melbourne Strikers',
        name: p.name,
        role: p.role,
        battingOrder: p.order,
      })),
    ];

    await tx.insert(players).values(playerValues).onConflictDoNothing();
  });

  // Seed initial 8 realistic deliveries so the scoreboard feels alive on first load
  for (let i = 0; i < 8; i++) {
    await generateNextBall('demo', { skipAi: true, skipBroadcast: true });
  }

  startMatchSimulatorLoop('demo', 3000);
}

export async function createCustomMatch(params: {
  id: string;
  title: string;
  series?: string;
  venue: string;
  teamA: string;
  teamAShort: string;
  teamB: string;
  teamBShort: string;
  oversLimit?: number;
  startSimulator?: boolean;
}): Promise<MatchRecord> {
  const cleanId = params.id
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 40);

  if (!cleanId) {
    throw new Error('Invalid match ID.');
  }

  const oversLimit = Math.min(50, Math.max(2, params.oversLimit ?? 20));
  const simRun = params.startSimulator ?? false;

  const created = await db.transaction(async (tx) => {
    const [m] = await tx
      .insert(matches)
      .values({
        id: cleanId,
        title: params.title,
        series: params.series || 'KrikBuzz Premier T20',
        format: oversLimit <= 20 ? 'T20' : 'ODI',
        venue: params.venue,
        teamA: params.teamA,
        teamAShort: params.teamAShort.toUpperCase().slice(0, 4),
        teamB: params.teamB,
        teamBShort: params.teamBShort.toUpperCase().slice(0, 4),
        oversLimit,
        status: 'live',
        currentInnings: 1,
        simulatorRunning: simRun,
        simulatorIntervalMs: 3000,
        tossInfo: `${params.teamA} won the toss and elected to bat first.`,
      })
      .returning();

    await tx.insert(innings).values([
      {
        matchId: cleanId,
        inningsNumber: 1,
        battingTeam: params.teamA,
        bowlingTeam: params.teamB,
        status: 'in_progress',
      },
      {
        matchId: cleanId,
        inningsNumber: 2,
        battingTeam: params.teamB,
        bowlingTeam: params.teamA,
        status: 'in_progress',
      },
    ]);

    const playerValues = [
      ...TEAM_A_PLAYERS.map((p, idx) => ({
        matchId: cleanId,
        team: params.teamA,
        name: `${p.name}`,
        role: p.role,
        battingOrder: idx + 1,
      })),
      ...TEAM_B_PLAYERS.map((p, idx) => ({
        matchId: cleanId,
        team: params.teamB,
        name: `${p.name}`,
        role: p.role,
        battingOrder: idx + 1,
      })),
    ];

    await tx.insert(players).values(playerValues);
    return m;
  });

  if (simRun) {
    startMatchSimulatorLoop(cleanId, 3000);
  }

  return {
    id: created.id,
    title: created.title,
    series: created.series,
    format: created.format,
    venue: created.venue,
    teamA: created.teamA,
    teamAShort: created.teamAShort,
    teamB: created.teamB,
    teamBShort: created.teamBShort,
    oversLimit: created.oversLimit,
    status: created.status as MatchRecord['status'],
    currentInnings: created.currentInnings,
    simulatorRunning: created.simulatorRunning,
    simulatorIntervalMs: created.simulatorIntervalMs,
    tossInfo: created.tossInfo,
    resultText: created.resultText,
    latestSeq: 0,
  };
}

interface DeliveryOutcome {
  runsOffBat: number;
  extras: number;
  extraType: 'wide' | 'noball' | 'bye' | 'legbye' | null;
  legalBall: boolean;
  isWicket: boolean;
  wicketType: 'bowled' | 'caught' | 'lbw' | 'run out' | 'stumped' | null;
  isFour: boolean;
  isSix: boolean;
  eventLabel: string;
}

function rollDelivery(): DeliveryOutcome {
  const r = Math.random();
  // Weighted realistic T20 outcome distribution
  if (r < 0.24) {
    return { runsOffBat: 0, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, isFour: false, isSix: false, eventLabel: '0' };
  }
  if (r < 0.56) {
    return { runsOffBat: 1, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, isFour: false, isSix: false, eventLabel: '1' };
  }
  if (r < 0.69) {
    return { runsOffBat: 2, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, isFour: false, isSix: false, eventLabel: '2' };
  }
  if (r < 0.72) {
    return { runsOffBat: 3, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, isFour: false, isSix: false, eventLabel: '3' };
  }
  if (r < 0.84) {
    return { runsOffBat: 4, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, isFour: true, isSix: false, eventLabel: '4' };
  }
  if (r < 0.90) {
    return { runsOffBat: 6, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, isFour: false, isSix: true, eventLabel: '6' };
  }
  if (r < 0.945) {
    const wTypes: Array<'caught' | 'bowled' | 'lbw' | 'run out' | 'stumped'> = ['caught', 'bowled', 'lbw', 'caught', 'stumped', 'run out'];
    const wt = wTypes[Math.floor(Math.random() * wTypes.length)];
    return { runsOffBat: 0, extras: 0, extraType: null, legalBall: true, isWicket: true, wicketType: wt, isFour: false, isSix: false, eventLabel: 'W' };
  }
  if (r < 0.97) {
    return { runsOffBat: 0, extras: 1, extraType: 'wide', legalBall: false, isWicket: false, wicketType: null, isFour: false, isSix: false, eventLabel: 'WD' };
  }
  if (r < 0.985) {
    const batOnNoBall = Math.random() < 0.4 ? 1 : Math.random() < 0.25 ? 4 : 0;
    return {
      runsOffBat: batOnNoBall,
      extras: 1,
      extraType: 'noball',
      legalBall: false,
      isWicket: false,
      wicketType: null,
      isFour: batOnNoBall === 4,
      isSix: false,
      eventLabel: batOnNoBall > 0 ? `NB+${batOnNoBall}` : 'NB',
    };
  }
  if (r < 0.993) {
    return { runsOffBat: 0, extras: 1, extraType: 'legbye', legalBall: true, isWicket: false, wicketType: null, isFour: false, isSix: false, eventLabel: 'LB' };
  }
  return { runsOffBat: 0, extras: 1, extraType: 'bye', legalBall: true, isWicket: false, wicketType: null, isFour: false, isSix: false, eventLabel: 'B' };
}

export async function generateNextBall(
  matchId: string,
  options: { skipAi?: boolean; skipBroadcast?: boolean } = {},
): Promise<BallRecord | null> {
  if (STEP_IN_FLIGHT.has(matchId)) {
    return null;
  }
  STEP_IN_FLIGHT.add(matchId);

  try {
    const outcomeResult = await db.transaction(async (tx) => {
      // Lock the match row inside the transaction to guarantee strictly monotonic, gapless seq!
      const lockRes = await tx.execute(
        sql`SELECT * FROM matches WHERE id = ${matchId} FOR UPDATE`,
      );
      const matchRow = lockRes.rows[0] as
        | {
            id: string;
            overs_limit: number;
            status: string;
            current_innings: number;
            team_a: string;
            team_b: string;
            simulator_running: boolean;
            simulator_interval_ms: number;
          }
        | undefined;

      if (!matchRow) return null;

      // Auto-restart demo match if previously completed so `demo` is ALWAYS live!
      if (matchRow.status === 'completed') {
        if (matchId === 'demo') {
          await tx.delete(predictionResults).where(eq(predictionResults.matchId, matchId));
          await tx.delete(predictions).where(eq(predictions.matchId, matchId));
          await tx.delete(balls).where(eq(balls.matchId, matchId));
          await tx
            .update(innings)
            .set({
              totalRuns: 0,
              wickets: 0,
              legalBalls: 0,
              extrasTotal: 0,
              extrasWides: 0,
              extrasNoBalls: 0,
              extrasByes: 0,
              extrasLegByes: 0,
              target: null,
              status: 'in_progress',
            })
            .where(eq(innings.matchId, matchId));
          await tx
            .update(matches)
            .set({
              status: 'live',
              currentInnings: 1,
              resultText: null,
              updatedAt: new Date(),
            })
            .where(eq(matches.id, matchId));
          matchRow.status = 'live';
          matchRow.current_innings = 1;
        } else {
          return null;
        }
      }

      const [innRow] = await tx
        .select()
        .from(innings)
        .where(and(eq(innings.matchId, matchId), eq(innings.inningsNumber, matchRow.current_innings)))
        .limit(1);

      if (!innRow) return null;

      const allMatchPlayers = await tx
        .select()
        .from(players)
        .where(eq(players.matchId, matchId))
        .orderBy(asc(players.battingOrder));

      const batRoster = allMatchPlayers
        .filter((p) => p.team === innRow.battingTeam)
        .map((p) => p.name);
      const bowlRoster = allMatchPlayers
        .filter((p) => p.team === innRow.bowlingTeam)
        .sort((a, b) => b.battingOrder - a.battingOrder)
        .slice(0, 5)
        .map((p) => p.name);

      const fallbackBat = batRoster.length >= 2 ? batRoster : TEAM_A_PLAYERS.map((p) => p.name);
      const fallbackBowl = bowlRoster.length >= 1 ? bowlRoster : TEAM_B_PLAYERS.slice(6).map((p) => p.name);

      // Determine latest seq across entire match
      const seqRes = await tx
        .select({ maxSeq: sql<number>`COALESCE(MAX(${balls.seq}), 0)::int` })
        .from(balls)
        .where(eq(balls.matchId, matchId));
      const nextSeq = (seqRes[0]?.maxSeq ?? 0) + 1;

      // Load current innings balls to compute striker, non-striker, bowler, and over state accurately
      const innBallsRows = await tx
        .select()
        .from(balls)
        .where(and(eq(balls.matchId, matchId), eq(balls.inningsNumber, matchRow.current_innings)))
        .orderBy(asc(balls.seq));

      const legalBallsBefore = innBallsRows.filter((b) => b.legalBall).length;
      const currentOverNumber = Math.floor(legalBallsBefore / 6);
      const legalInCurrentOver = legalBallsBefore % 6;

      // Determine current batter pair
      let striker = fallbackBat[0];
      let nonStriker = fallbackBat[1];
      const dismissedSet = new Set<string>();
      for (const b of innBallsRows) {
        if (b.isWicket) {
          dismissedSet.add(b.dismissedPlayer || b.batterName);
        }
      }
      if (innBallsRows.length > 0) {
        const last = innBallsRows[innBallsRows.length - 1];
        striker = last.batterName;
        nonStriker = last.nonStrikerName;

        if (last.isWicket) {
          const outName = last.dismissedPlayer || last.batterName;
          const used = new Set<string>();
          for (const b of innBallsRows) {
            used.add(b.batterName);
            used.add(b.nonStrikerName);
          }
          const nextBat = fallbackBat.find((name) => !used.has(name) && !dismissedSet.has(name)) ?? fallbackBat[fallbackBat.length - 1];
          if (outName === striker) striker = nextBat;
          else if (outName === nonStriker) nonStriker = nextBat;
        } else if (last.runsOffBat % 2 === 1) {
          [striker, nonStriker] = [nonStriker, striker];
        }
        if (last.legalBall && last.ballInOver === 6) {
          [striker, nonStriker] = [nonStriker, striker];
        }
      }

      const bowler = fallbackBowl[currentOverNumber % fallbackBowl.length];

      // Roll delivery outcome
      const outcome = rollDelivery();
      const totalRunsOnBall = outcome.runsOffBat + outcome.extras;
      const ballInOver = outcome.legalBall ? legalInCurrentOver + 1 : legalInCurrentOver + 1;

      const runsAfter = innRow.totalRuns + totalRunsOnBall;
      const wicketsAfter = innRow.wickets + (outcome.isWicket ? 1 : 0);
      const legalBallsAfter = innRow.legalBalls + (outcome.legalBall ? 1 : 0);
      const scoreAfter = `${runsAfter}/${wicketsAfter} (${formatOvers(legalBallsAfter)})`;

      const fallbackComm = generateFallbackCommentary({
        overNumber: currentOverNumber,
        ballInOver,
        batterName: striker,
        bowlerName: bowler,
        runsOffBat: outcome.runsOffBat,
        extras: outcome.extras,
        extraType: outcome.extraType,
        totalRuns: totalRunsOnBall,
        isWicket: outcome.isWicket,
        wicketType: outcome.wicketType,
        dismissedPlayer: outcome.isWicket ? striker : null,
        eventLabel: outcome.eventLabel,
        scoreAfter,
      });

      // Persist delivery
      const [insertedBall] = await tx
        .insert(balls)
        .values({
          matchId,
          inningsNumber: matchRow.current_innings,
          seq: nextSeq,
          overNumber: currentOverNumber,
          ballInOver,
          legalBall: outcome.legalBall,
          batterName: striker,
          nonStrikerName: nonStriker,
          bowlerName: bowler,
          runsOffBat: outcome.runsOffBat,
          extras: outcome.extras,
          extraType: outcome.extraType,
          totalRuns: totalRunsOnBall,
          isWicket: outcome.isWicket,
          wicketType: outcome.wicketType,
          dismissedPlayer: outcome.isWicket ? striker : null,
          isFour: outcome.isFour,
          isSix: outcome.isSix,
          eventLabel: outcome.eventLabel,
          commentary: fallbackComm,
          commentarySource: 'fallback',
        })
        .returning();

      // Update innings aggregate cache (source of truth remains `balls`)
      await tx
        .update(innings)
        .set({
          totalRuns: runsAfter,
          wickets: wicketsAfter,
          legalBalls: legalBallsAfter,
          extrasTotal: innRow.extrasTotal + outcome.extras,
          extrasWides: innRow.extrasWides + (outcome.extraType === 'wide' ? outcome.extras : 0),
          extrasNoBalls: innRow.extrasNoBalls + (outcome.extraType === 'noball' ? outcome.extras : 0),
          extrasByes: innRow.extrasByes + (outcome.extraType === 'bye' ? outcome.extras : 0),
          extrasLegByes: innRow.extrasLegByes + (outcome.extraType === 'legbye' ? outcome.extras : 0),
        })
        .where(eq(innings.id, innRow.id));

      // Lock any open predictions for this over as soon as the over starts!
      if (legalInCurrentOver === 0 && innBallsRows.filter((b) => b.overNumber === currentOverNumber).length === 0) {
        await tx
          .update(predictions)
          .set({ status: 'locked' })
          .where(
            and(
              eq(predictions.matchId, matchId),
              eq(predictions.inningsNumber, matchRow.current_innings),
              eq(predictions.overNumber, currentOverNumber),
              eq(predictions.status, 'open'),
            ),
          );
      }

      // Check if this ball completes the over -> settle predictions exactly once!
      const overCompleted = outcome.legalBall && legalInCurrentOver === 5;
      const settledEvents: Array<{
        predictionId: number;
        userId: number;
        overNumber: number;
        points: number;
        outcome: string;
        actualRuns: number;
        actualBucket: string;
      }> = [];

      const inningsEndedByAllOut = wicketsAfter >= 10;
      const inningsEndedByOvers = legalBallsAfter >= matchRow.overs_limit * 6;
      const inningsEndedByChase =
        matchRow.current_innings === 2 && innRow.target !== null && runsAfter >= innRow.target;
      const inningsEnded = inningsEndedByAllOut || inningsEndedByOvers || inningsEndedByChase;

      if (overCompleted || inningsEnded) {
        const overRunsRows = await tx
          .select({ totalRuns: sql<number>`COALESCE(SUM(${balls.totalRuns}), 0)::int` })
          .from(balls)
          .where(
            and(
              eq(balls.matchId, matchId),
              eq(balls.inningsNumber, matchRow.current_innings),
              eq(balls.overNumber, currentOverNumber),
            ),
          );
        const actualOverRuns = overRunsRows[0]?.totalRuns ?? totalRunsOnBall;

        const openOrLockedPreds = await tx
          .select()
          .from(predictions)
          .where(
            and(
              eq(predictions.matchId, matchId),
              eq(predictions.inningsNumber, matchRow.current_innings),
              eq(predictions.overNumber, currentOverNumber),
              sql`${predictions.status} IN ('open', 'locked')`,
            ),
          );

        for (const pred of openOrLockedPreds) {
          const scored = scorePrediction(pred.bucket as PredictionBucket, actualOverRuns);
          const insertedResults = await tx
            .insert(predictionResults)
            .values({
              predictionId: pred.id,
              matchId,
              inningsNumber: pred.inningsNumber,
              overNumber: pred.overNumber,
              userId: pred.userId,
              userDisplayName: pred.userDisplayName,
              actualRuns: actualOverRuns,
              actualBucket: scored.actualBucket,
              predictedBucket: pred.bucket,
              points: scored.points,
              outcome: scored.outcome,
            })
            .onConflictDoNothing()
            .returning();

          if (insertedResults[0]) {
            await tx
              .update(predictions)
              .set({ status: 'settled' })
              .where(eq(predictions.id, pred.id));

            settledEvents.push({
              predictionId: pred.id,
              userId: pred.userId,
              overNumber: pred.overNumber,
              points: scored.points,
              outcome: scored.outcome,
              actualRuns: actualOverRuns,
              actualBucket: scored.actualBucket,
            });
          }
        }
      }

      // Transition innings or finish match
      if (inningsEnded) {
        await tx
          .update(innings)
          .set({ status: 'completed' })
          .where(eq(innings.id, innRow.id));

        if (matchRow.current_innings === 1) {
          const target = runsAfter + 1;
          await tx
            .update(innings)
            .set({ target, status: 'in_progress' })
            .where(and(eq(innings.matchId, matchId), eq(innings.inningsNumber, 2)));
          await tx
            .update(matches)
            .set({ currentInnings: 2, updatedAt: new Date() })
            .where(eq(matches.id, matchId));
        } else {
          let resultText = 'Match tied.';
          if (innRow.target !== null) {
            if (runsAfter >= innRow.target) {
              const wktsLeft = 10 - wicketsAfter;
              resultText = `${innRow.battingTeam} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}.`;
            } else if (runsAfter < innRow.target - 1) {
              const runMargin = innRow.target - 1 - runsAfter;
              resultText = `${innRow.bowlingTeam} won by ${runMargin} run${runMargin === 1 ? '' : 's'}.`;
            }
          }
          await tx
            .update(matches)
            .set({
              status: 'completed',
              resultText,
              simulatorRunning: matchId === 'demo',
              updatedAt: new Date(),
            })
            .where(eq(matches.id, matchId));
        }
      } else {
        await tx
          .update(matches)
          .set({ updatedAt: new Date() })
          .where(eq(matches.id, matchId));
      }

      return {
        ball: mapBallRow(insertedBall),
        battingTeam: innRow.battingTeam,
        scoreAfter,
        settledEvents,
      };
    });

    if (!outcomeResult) return null;

    // Broadcast ball immediately BEFORE async Gemini commentary generation!
    if (!options.skipBroadcast) {
      broadcastBall(matchId, outcomeResult.ball);
      for (const settled of outcomeResult.settledEvents) {
        broadcastToMatch(matchId, {
          type: 'prediction_settled',
          data: settled,
        });
      }
    }

    // Async non-blocking Gemini commentary enrichment for key moments (wickets, boundaries, over end)
    // so the continuous 3-second simulator does not exhaust API quota on routine dots/singles.
    const isKeyMoment =
      outcomeResult.ball.isWicket ||
      outcomeResult.ball.isSix ||
      outcomeResult.ball.isFour ||
      (outcomeResult.ball.legalBall && outcomeResult.ball.ballInOver === 6);

    if (!options.skipAi && isKeyMoment) {
      void enrichBallCommentaryAsync(
        matchId,
        outcomeResult.ball,
        outcomeResult.scoreAfter,
        outcomeResult.battingTeam,
      );
    }

    return outcomeResult.ball;
  } finally {
    STEP_IN_FLIGHT.delete(matchId);
  }
}

async function enrichBallCommentaryAsync(
  matchId: string,
  ball: BallRecord,
  scoreAfter: string,
  battingTeam: string,
): Promise<void> {
  try {
    const res = await generateAiCommentary({
      ball,
      scoreAfter,
      battingTeam,
    });
    if (res.source === 'gemini') {
      await db
        .update(balls)
        .set({ commentary: res.commentary, commentarySource: 'gemini' })
        .where(eq(balls.id, ball.id));

      broadcastToMatch(matchId, {
        type: 'commentary_update',
        seq: ball.seq,
        data: {
          seq: ball.seq,
          commentary: res.commentary,
          commentarySource: 'gemini',
        },
      });
    }
  } catch (error) {
    console.error('Async commentary enrichment failed:', error instanceof Error ? error.message : error);
  }
}

export function startMatchSimulatorLoop(matchId: string, intervalMs = 3000): void {
  stopMatchSimulatorLoop(matchId);
  const clamped = Math.max(1500, Math.min(15000, intervalMs));
  const timer = setInterval(() => {
    void generateNextBall(matchId).catch((err) => {
      console.error(`Simulator tick error for ${matchId}:`, err instanceof Error ? err.message : err);
    });
  }, clamped);
  MATCH_TIMERS.set(matchId, timer);
}

export function stopMatchSimulatorLoop(matchId: string): void {
  const existing = MATCH_TIMERS.get(matchId);
  if (existing) {
    clearInterval(existing);
    MATCH_TIMERS.delete(matchId);
  }
}

export async function resetMatch(matchId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(predictionResults).where(eq(predictionResults.matchId, matchId));
    await tx.delete(predictions).where(eq(predictions.matchId, matchId));
    await tx.delete(balls).where(eq(balls.matchId, matchId));
    await tx
      .update(innings)
      .set({
        totalRuns: 0,
        wickets: 0,
        legalBalls: 0,
        extrasTotal: 0,
        extrasWides: 0,
        extrasNoBalls: 0,
        extrasByes: 0,
        extrasLegByes: 0,
        target: null,
        status: 'in_progress',
      })
      .where(eq(innings.matchId, matchId));
    await tx
      .update(matches)
      .set({
        status: 'live',
        currentInnings: 1,
        resultText: null,
        updatedAt: new Date(),
      })
      .where(eq(matches.id, matchId));
  });

  // Seed 2 opening balls so the scorecard isn't empty
  await generateNextBall(matchId, { skipAi: true });
  await generateNextBall(matchId, { skipAi: true });

  broadcastToMatch(matchId, {
    type: 'match_state',
    data: { matchId, reset: true },
  });
}

export async function getMatchDetail(matchId: string): Promise<MatchDetailResponse | null> {
  const [m] = await db.select().from(matches).where(eq(matches.id, matchId)).limit(1);
  if (!m) return null;

  const [innRows, ballRows, playerRows] = await Promise.all([
    db
      .select()
      .from(innings)
      .where(eq(innings.matchId, matchId))
      .orderBy(asc(innings.inningsNumber)),
    db
      .select()
      .from(balls)
      .where(eq(balls.matchId, matchId))
      .orderBy(asc(balls.seq)),
    db
      .select()
      .from(players)
      .where(eq(players.matchId, matchId))
      .orderBy(asc(players.battingOrder)),
  ]);

  const mappedBalls = ballRows.map(mapBallRow);
  const latestSeq = mappedBalls.length > 0 ? mappedBalls[mappedBalls.length - 1].seq : 0;

  const computedInnings: InningsScoreboard[] = innRows.map((inn) => {
    const innBalls = mappedBalls.filter((b) => b.inningsNumber === inn.inningsNumber);
    const roster = playerRows
      .filter((p) => p.team === inn.battingTeam)
      .map((p) => p.name);
    return computeInningsScoreboard(
      {
        inningsNumber: inn.inningsNumber,
        battingTeam: inn.battingTeam,
        bowlingTeam: inn.bowlingTeam,
        target: inn.target,
        status: inn.status as 'in_progress' | 'completed',
      },
      innBalls,
      m.oversLimit,
      roster,
    );
  });

  const activeInnings =
    computedInnings.find((i) => i.inningsNumber === m.currentInnings) ?? computedInnings[0] ?? null;

  // Next-over prediction window: always target the upcoming over (currentOver + 1), locked once started
  const currentLegalBalls = activeInnings?.legalBalls ?? 0;
  const currentOverNumber = Math.floor(currentLegalBalls / 6);
  const ballsInCurrentOver = currentLegalBalls % 6;
  const targetOverNumber = Math.min(m.oversLimit - 1, currentOverNumber + 1);
  const isLocked = m.status !== 'live' || currentOverNumber >= m.oversLimit - 1;

  return {
    match: {
      id: m.id,
      title: m.title,
      series: m.series,
      format: m.format,
      venue: m.venue,
      teamA: m.teamA,
      teamAShort: m.teamAShort,
      teamB: m.teamB,
      teamBShort: m.teamBShort,
      oversLimit: m.oversLimit,
      status: m.status as MatchRecord['status'],
      currentInnings: m.currentInnings,
      simulatorRunning: m.simulatorRunning,
      simulatorIntervalMs: m.simulatorIntervalMs,
      tossInfo: m.tossInfo,
      resultText: m.resultText,
      latestSeq,
    },
    innings: computedInnings,
    activeInnings,
    recentBalls: [...mappedBalls].reverse().slice(0, 60),
    predictionWindow: {
      inningsNumber: m.currentInnings,
      targetOverNumber,
      displayOver: targetOverNumber + 1,
      isLocked,
      currentOverNumber,
      ballsInCurrentOver,
      note: isLocked
        ? 'Prediction window is closed for the final over of this innings.'
        : `Open for Over ${targetOverNumber + 1}. Locks automatically when the first ball of Over ${targetOverNumber + 1} is bowled.`,
    },
  };
}

export async function getSimulatorStatuses(): Promise<
  Array<{ matchId: string; running: boolean; intervalMs: number; latestSeq: number }>
> {
  const allMatches = await db.select().from(matches).orderBy(asc(matches.createdAt));
  const seqRows = await db
    .select({
      matchId: balls.matchId,
      maxSeq: sql<number>`COALESCE(MAX(${balls.seq}), 0)::int`,
    })
    .from(balls)
    .groupBy(balls.matchId);
  const seqMap = new Map(seqRows.map((r) => [r.matchId, r.maxSeq]));

  return allMatches.map((m) => ({
    matchId: m.id,
    running: MATCH_TIMERS.has(m.id) && m.simulatorRunning,
    intervalMs: m.simulatorIntervalMs,
    latestSeq: seqMap.get(m.id) ?? 0,
  }));
}

export async function getRecentModerationRows(matchId?: string) {
  return db
    .select()
    .from(matches)
    .where(matchId ? eq(matches.id, matchId) : sql`true`)
    .orderBy(desc(matches.updatedAt));
}
