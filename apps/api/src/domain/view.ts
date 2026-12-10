import { desc, eq } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { audit, leadStages, notifications, users } from '../db/schema.js';
import type { Actor } from './roles.js';
import { MODULES } from './roles.js';
import { publicUser } from './users.js';
import { leadsView } from './leads.js';

/**
 * Role-projected workspace state (doc 12 `view`). Each slice extends this projection;
 * data a role may not see is never queried for that role.
 */
export async function view(tx: Tx, actor: Actor, _now: number) {
  const result: Record<string, unknown> = {
    me: { id: actor.id, name: actor.name, email: actor.email, role: actor.role, active: actor.active },
    modules: MODULES[actor.role],
    gate: null,
    notifications: await tx.select({ id: notifications.id, text: notifications.text, at: notifications.createdAt, readAt: notifications.readAt })
      .from(notifications).where(eq(notifications.userId, actor.id)).orderBy(desc(notifications.id)).limit(100),
  };
  if (actor.role === 'Admin') {
    result.users = (await tx.select().from(users).orderBy(users.id)).map(publicUser);
    result.audit = await tx.select().from(audit).orderBy(desc(audit.id)).limit(200);
  }
  if (actor.role === 'Admin' || actor.role === 'Sales') {
    result.stages = (await tx.select().from(leadStages).orderBy(leadStages.position)).map((s) => s.label);
    Object.assign(result, await leadsView(tx, actor));
  }
  return result;
}
