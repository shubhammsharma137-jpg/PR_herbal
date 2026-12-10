import { and, eq } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { audit as auditTable, notifications, users } from '../db/schema.js';
import { requireThat } from './errors.js';
import type { Actor, Role } from './roles.js';
import { iso } from './time.js';

/** Everything a domain command needs: the open transaction, who is acting, and the clock. */
export interface Ctx { tx: Tx; actor: Actor; now: number }

export function allow(actor: Actor | null | undefined, ...permitted: Role[]): asserts actor is Actor {
  requireThat(actor && permitted.includes(actor.role), 'Access denied', 403);
}

/** Append an audit event. actor null = system job. */
export async function writeAudit(tx: Tx, actor: { id: number } | null, event: string, target: number | null, now: number, detail = '') {
  await tx.insert(auditTable).values({ actorId: actor?.id ?? null, event, target, detail, createdAt: new Date(now) });
}

/** Per-user notification, deduplicated on (user, key) (doc 15). */
export async function notify(tx: Tx, key: string, userId: number | null | undefined, text: string, now: number) {
  if (!userId) return;
  await tx.insert(notifications).values({ userId, key, text, createdAt: new Date(now) }).onConflictDoNothing();
}

export async function activeUsersWithRole(tx: Tx, role: Role) {
  return tx.select().from(users).where(and(eq(users.role, role), eq(users.active, true))).orderBy(users.id);
}

export const toActor = (row: typeof users.$inferSelect): Actor => ({
  id: row.id, name: row.name, email: row.email, role: row.role, active: row.active, reportFrom: row.reportFrom,
});

export { iso };
