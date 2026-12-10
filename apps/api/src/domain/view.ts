import { desc, eq } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { audit, leadStages, notifications, users } from '../db/schema.js';
import type { Actor } from './roles.js';
import { MODULES } from './roles.js';
import { publicUser } from './users.js';
import { leadsView } from './leads.js';
import { customersView } from './customers.js';
import { estimatesView } from './estimates.js';
import { mastersView } from './masters.js';
import { stock } from '../db/schema.js';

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
  if (['Admin', 'Sales', 'Accounts'].includes(actor.role)) {
    const estimates = await estimatesView(tx, actor);
    const related = [...new Set(estimates.map((e) => e.customerId))];
    const customers = await customersView(tx, actor, related);
    result.customers = actor.role === 'Sales' ? customers.filter((c) => c.ownerId === actor.id) : customers;
    // Sales may see the name of a customer on a document assigned to them even if another Sales owns the account.
    if (actor.role === 'Sales') result.documentCustomers = customers.filter((c) => c.ownerId !== actor.id).map(({ id, name }) => ({ id, name }));
    result.estimates = estimates;
    if (actor.role === 'Accounts') result.salespeople = await tx.select({ id: users.id, name: users.name, active: users.active }).from(users).where(eq(users.role, 'Sales'));
    Object.assign(result, await mastersView(tx));
  }
  if (actor.role === 'Admin' || actor.role === 'Production') result.stock = await tx.select().from(stock).orderBy(stock.name);
  return result;
}
