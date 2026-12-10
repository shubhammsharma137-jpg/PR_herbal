import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { sessions, users } from '../db/schema.js';

export const SESSION_COOKIE = 'crm_session';
/** Idle timeout and absolute lifetime (doc 12: short sessions with rotation/revocation). */
export const IDLE_MS = 2 * 60 * 60 * 1000;
export const ABSOLUTE_MS = 12 * 60 * 60 * 1000;

const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export async function createSession(db: Db, userId: number, meta: { ip?: string; userAgent?: string }, now = Date.now()) {
  const token = randomBytes(32).toString('base64url');
  const csrf = randomBytes(24).toString('base64url');
  await db.insert(sessions).values({
    id: digest(token), userId, csrf, createdAt: new Date(now), lastSeenAt: new Date(now),
    expiresAt: new Date(now + ABSOLUTE_MS), ip: meta.ip ?? null, userAgent: meta.userAgent?.slice(0, 300) ?? null,
  });
  return { token, csrf };
}

/** Resolve a session token to its active user, enforcing idle/absolute expiry; touches last_seen. */
export async function resolveSession(db: Db, token: string | undefined, now = Date.now()) {
  if (!token || token.length > 100) return null;
  const id = digest(token);
  const [row] = await db.select({ session: sessions, user: users }).from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, id), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date(now))));
  if (!row || !row.user.active) return null;
  if (now - row.session.lastSeenAt.getTime() > IDLE_MS) {
    await db.update(sessions).set({ revokedAt: new Date(now) }).where(eq(sessions.id, id));
    return null;
  }
  if (now - row.session.lastSeenAt.getTime() > 60_000) {
    await db.update(sessions).set({ lastSeenAt: new Date(now) }).where(eq(sessions.id, id));
  }
  return row;
}

export async function revokeSession(db: Db, token: string | undefined, now = Date.now()) {
  if (!token) return;
  await db.update(sessions).set({ revokedAt: new Date(now) }).where(eq(sessions.id, digest(token)));
}

export async function revokeUserSessions(db: Pick<Db, 'update'>, userId: number, now = Date.now()) {
  await db.update(sessions).set({ revokedAt: new Date(now) }).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}
