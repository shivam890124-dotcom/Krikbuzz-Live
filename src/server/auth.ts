import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import type { AuthUser, UserRole } from '../types/cricket.ts';

// Initial admin email from workspace setup for seamless Firebase Auth RBAC.
const INITIAL_ADMIN_EMAIL = 'shivam890124@gmail.com';

// Server-side HMAC session secret with random fallback (never exposed to client).
const SESSION_SECRET =
  process.env['SESSION_SECRET'] && process.env['SESSION_SECRET'].length >= 16
    ? process.env['SESSION_SECRET']
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

interface SessionPayload {
  userId: number;
  uid: string;
  email: string;
  role: UserRole;
  exp: number;
}

export function signSessionToken(user: {
  id: number;
  uid: string;
  email: string;
  role: UserRole;
}): string {
  const payload: SessionPayload = {
    userId: user.id,
    uid: user.uid,
    email: user.email,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `kbz.${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token.startsWith('kbz.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.userId !== 'number' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function upsertFirebaseUser(
  uid: string,
  email: string,
  displayName?: string | null,
): Promise<AuthUser> {
  const normalizedEmail = email.trim().toLowerCase();
  const safeName = (displayName || normalizedEmail.split('@')[0] || 'Cricket Fan').trim().slice(0, 48);
  const defaultRole: UserRole = normalizedEmail === INITIAL_ADMIN_EMAIL ? 'admin' : 'fan';

  try {
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing[0]) {
      const nextRole: UserRole =
        normalizedEmail === INITIAL_ADMIN_EMAIL
          ? 'admin'
          : (existing[0].role as UserRole);
      const [updated] = await db
        .update(users)
        .set({ email: normalizedEmail, displayName: safeName, role: nextRole })
        .where(eq(users.id, existing[0].id))
        .returning();
      return {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        displayName: updated.displayName,
        role: updated.role as UserRole,
        createdAt: updated.createdAt.toISOString(),
      };
    }

    // Handle case where email already exists from password signup.
    const byEmail = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (byEmail[0]) {
      const nextRole: UserRole =
        normalizedEmail === INITIAL_ADMIN_EMAIL
          ? 'admin'
          : (byEmail[0].role as UserRole);
      const [updated] = await db
        .update(users)
        .set({ uid, displayName: safeName || byEmail[0].displayName, role: nextRole })
        .where(eq(users.id, byEmail[0].id))
        .returning();
      return {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        displayName: updated.displayName,
        role: updated.role as UserRole,
        createdAt: updated.createdAt.toISOString(),
      };
    }

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        displayName: safeName,
        role: defaultRole,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: normalizedEmail, displayName: safeName },
      })
      .returning();

    return {
      id: created.id,
      uid: created.uid,
      email: created.email,
      displayName: created.displayName,
      role: created.role as UserRole,
      createdAt: created.createdAt.toISOString(),
    };
  } catch (error) {
    console.error('Failed to upsert Firebase user:', error);
    throw new Error('Authentication sync failed.', { cause: error });
  }
}

export interface AuthRequest extends Request {
  authUser?: AuthUser;
}

export async function resolveAuthUser(req: Request): Promise<AuthUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  // 1. Custom HMAC session token (from POST /api/auth/signup or /api/auth/login)
  if (token.startsWith('kbz.')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    try {
      const [row] = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1);
      if (!row) return null;
      return {
        id: row.id,
        uid: row.uid,
        email: row.email,
        displayName: row.displayName,
        role: row.role as UserRole,
        createdAt: row.createdAt.toISOString(),
      };
    } catch (error) {
      console.error('Database lookup failed during session verification:', error);
      return null;
    }
  }

  // 2. Firebase ID token (from Google Popup Sign-In)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? `${decoded.uid}@users.krikbuzz.local`;
    return await upsertFirebaseUser(decoded.uid, email, decoded.name);
  } catch (error) {
    console.error('Firebase ID token verification failed:', error);
    return null;
  }
}

export const attachOptionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  req.authUser = (await resolveAuthUser(req)) ?? undefined;
  next();
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.authUser = user;
  next();
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const user = await resolveAuthUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in as an admin.' });
    return;
  }
  if (user.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden: Admin access is required for this action.' });
    return;
  }
  req.authUser = user;
  next();
};

export async function hasAnyLocalAdmin(): Promise<boolean> {
  const result = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(eq(users.role, 'admin'));
  return (result[0]?.count ?? 0) > 0;
}
