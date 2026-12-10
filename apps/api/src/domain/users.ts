import { count, eq, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { users } from '../db/schema.js';
import { revokeUserSessions } from '../auth/sessions.js';
import { checkPasswordPolicy, hashPassword } from '../auth/passwords.js';
import { allow, writeAudit, type Ctx } from './context.js';
import { requireThat } from './errors.js';
import { ROLES, type Role } from './roles.js';
import { EMAIL_RE, required } from './text.js';
import { istDate } from './time.js';

export const publicUser = (u: typeof users.$inferSelect) => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active });

/** Admin creates a membership by email (doc 12). Optional temporary password forces a change at first sign-in. */
export async function createUser({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin');
  return insertUser(tx, actor, data, now);
}

export async function insertUser(tx: Tx, actor: { id: number } | null, data: Record<string, unknown>, now: number) {
  const name = required(data.name, 'Name');
  const email = required(data.email, 'Email').toLowerCase();
  requireThat(EMAIL_RE.test(email), 'Enter a valid email');
  requireThat(ROLES.includes(data.role as Role), 'Choose a role');
  const [existing] = await tx.select({ id: users.id }).from(users).where(eq(sql`lower(${users.email})`, email));
  requireThat(!existing, 'User already exists');
  const passwordHash = data.password ? await hashPassword(checkPasswordPolicy(data.password)) : null;
  const [user] = await tx.insert(users).values({
    name, email, role: data.role as Role, active: true, passwordHash,
    mustChangePassword: Boolean(passwordHash) && data.mustChangePassword !== false,
    reportFrom: istDate(now), createdAt: new Date(now),
  }).returning();
  await writeAudit(tx, actor, 'user.create', user!.id, now);
  return publicUser(user!);
}

export async function toggleUser({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin');
  const id = Number(data.id);
  requireThat(id !== actor.id, 'You cannot disable your current account');
  const [user] = await tx.select().from(users).where(eq(users.id, id));
  requireThat(user, 'Record unavailable', 404);
  const active = !user.active;
  if (!active && user.role === 'Admin') {
    const [{ n }] = await tx.select({ n: count() }).from(users).where(sql`${users.role} = 'Admin' and ${users.active}`) as [{ n: number }];
    requireThat(n > 1, 'At least one active Admin is required');
  }
  await tx.update(users).set({ active }).where(eq(users.id, id));
  if (!active) await revokeUserSessions(tx, id, now);
  await writeAudit(tx, actor, 'user.toggle', id, now, String(active));
  return { ok: true };
}

/** Admin sets a temporary password; the user must change it and all their sessions end. */
export async function resetPassword({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin');
  const id = Number(data.id);
  const [user] = await tx.select().from(users).where(eq(users.id, id));
  requireThat(user, 'Record unavailable', 404);
  const passwordHash = await hashPassword(checkPasswordPolicy(data.password));
  await tx.update(users).set({ passwordHash, mustChangePassword: true, failedLogins: 0, lockedUntil: null }).where(eq(users.id, id));
  await revokeUserSessions(tx, id, now);
  await writeAudit(tx, actor, 'user.resetPassword', id, now);
  return { ok: true };
}
