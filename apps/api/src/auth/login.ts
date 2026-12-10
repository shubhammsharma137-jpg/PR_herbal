import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { users } from '../db/schema.js';
import { writeAudit } from '../domain/context.js';
import { Rejection, requireThat } from '../domain/errors.js';
import { checkPasswordPolicy, hashPassword, verifyPassword } from './passwords.js';
import { revokeUserSessions } from './sessions.js';

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const GENERIC = 'Incorrect email or password';

/** Password sign-in with lockout after repeated failures. Never reveals whether the email exists. */
export async function passwordLogin(db: Db, email: unknown, password: unknown, now = Date.now()) {
  requireThat(typeof email === 'string' && typeof password === 'string' && password.length <= 256, GENERIC, 401);
  const [user] = await db.select().from(users).where(eq(sql`lower(${users.email})`, email.trim().toLowerCase()));
  if (user?.lockedUntil && user.lockedUntil.getTime() > now) {
    throw new Rejection('Too many attempts. Try again in a few minutes.', 429);
  }
  const ok = await verifyPassword(user?.passwordHash ?? null, password);
  if (!user || !ok) {
    if (user) {
      const failures = user.failedLogins + 1;
      await db.update(users).set({
        failedLogins: failures >= MAX_FAILURES ? 0 : failures,
        lockedUntil: failures >= MAX_FAILURES ? new Date(now + LOCK_MS) : null,
      }).where(eq(users.id, user.id));
      await writeAudit(db as never, null, 'session.loginFailed', user.id, now);
    }
    throw new Rejection(GENERIC, 401);
  }
  requireThat(user.active, 'This account has no active CRM membership. Contact your CRM administrator.', 403);
  if (user.failedLogins || user.lockedUntil) await db.update(users).set({ failedLogins: 0, lockedUntil: null }).where(eq(users.id, user.id));
  await writeAudit(db as never, user, 'session.login', user.id, now);
  return user;
}

export async function changePassword(db: Db, userId: number, current: unknown, next: unknown, now = Date.now()) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  requireThat(user && typeof current === 'string' && await verifyPassword(user.passwordHash, current), 'Current password is incorrect', 422);
  const password = checkPasswordPolicy(next);
  requireThat(password !== current, 'Choose a new password');
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash: await hashPassword(password), mustChangePassword: false }).where(eq(users.id, userId));
    await revokeUserSessions(tx, userId, now);
    await writeAudit(tx, user, 'user.changePassword', userId, now);
  });
}

/** Creates the first Admin from environment on an empty database (replaces legacy owner bootstrap). */
export async function bootstrapOwner(db: Db, env: NodeJS.ProcessEnv, now = Date.now()) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(users) as [{ n: number }];
  if (!env.CRM_OWNER_EMAIL) return null;
  const password = env.CRM_OWNER_PASSWORD;
  if (n > 0) {
    // Owner recovery after a legacy import (T10): an existing, active Admin with no credential yet
    // gets the configured temporary password. Never creates an account and never overwrites one.
    if (!password) return null;
    const email = env.CRM_OWNER_EMAIL.trim().toLowerCase();
    const [owner] = await db.update(users).set({ passwordHash: await hashPassword(checkPasswordPolicy(password)), mustChangePassword: true })
      .where(and(eq(users.email, email), eq(users.role, 'Admin'), eq(users.active, true), isNull(users.passwordHash), isNull(users.oidcSubject))).returning();
    if (owner) await writeAudit(db as never, null, 'user.resetPassword', owner.id, now, 'owner recovery');
    return owner ?? null;
  }
  const [user] = await db.insert(users).values({
    name: env.CRM_OWNER_NAME || 'P R Herbal Admin', email: env.CRM_OWNER_EMAIL.trim().toLowerCase(), role: 'Admin',
    passwordHash: password ? await hashPassword(checkPasswordPolicy(password)) : null, mustChangePassword: Boolean(password),
  }).returning();
  await writeAudit(db as never, null, 'user.create', user!.id, now, 'bootstrap owner');
  return user!;
}
