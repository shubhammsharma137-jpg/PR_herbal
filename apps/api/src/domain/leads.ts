/**
 * Leads module (M02–M04): intake, dedup, assignment, activity, stages, call requests,
 * CSV import, IndiaMART intake and inactivity recall. Behaviour mirrors doc 08
 * (`lead.*`, `call.request`, `stage.save`, `leadOwner`, `assigned`, `jobs`) and BR-02/BR-03.
 */
import { and, asc, desc, eq, gt, inArray, isNull, lte, gte, notInArray, or, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { activities, callRequests, customers, leadStages, leads, leaves, settings, users } from '../db/schema.js';
import { allow, notify, writeAudit, type Ctx } from './context.js';
import { Rejection, requireThat } from './errors.js';
import type { Actor } from './roles.js';
import { nextSerial } from './serials.js';
import { clean, EMAIL_RE, phoneKey, required } from './text.js';
import { DAY_MS, istDate } from './time.js';

export type LeadRow = typeof leads.$inferSelect;
export const ACTIVITY_KINDS = ['Call', 'Communication', 'Completed follow-up', 'Schedule follow-up', 'Stage'] as const;
const QUALIFYING = ['Call', 'Communication', 'Completed follow-up'];
const CURSOR_KEY = 'assignmentCursor';

// ------------------------------------------------------------------ helpers

export async function stageLabels(tx: Tx) {
  return (await tx.select().from(leadStages).orderBy(asc(leadStages.position))).map((s) => s.label);
}

/** Approved leave covering `date` (inclusive). */
export async function onLeave(tx: Tx, userId: number, date: string) {
  const [row] = await tx.select({ id: leaves.id }).from(leaves)
    .where(and(eq(leaves.userId, userId), eq(leaves.status, 'Approved'), lte(leaves.start, date), gte(leaves.end, date))).limit(1);
  return Boolean(row);
}

async function isActiveSales(tx: Tx, id: number | null | undefined) {
  if (!id) return false;
  const [u] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, id), eq(users.role, 'Sales'), eq(users.active, true)));
  return Boolean(u);
}

/**
 * BR-02 manual choice or leave-aware round robin. The cursor is the last assigned user id
 * (legacy `state.cursor`), stored in `settings` and updated in the same transaction.
 */
export async function assignSales(tx: Tx, manual: unknown, date: string): Promise<number | null> {
  if (manual) {
    const [user] = await tx.select().from(users).where(eq(users.id, Number(manual)));
    requireThat(user, 'Record unavailable', 404);
    requireThat(user.role === 'Sales' && user.active, 'Select an active Sales user');
    return user.id;
  }
  const sales = await tx.select({ id: users.id }).from(users).where(and(eq(users.role, 'Sales'), eq(users.active, true))).orderBy(asc(users.id));
  const eligible: number[] = [];
  for (const s of sales) if (!(await onLeave(tx, s.id, date))) eligible.push(s.id);
  if (!eligible.length) return null;
  const [cur] = await tx.select().from(settings).where(eq(settings.key, CURSOR_KEY)).for('update');
  const cursor = Number(cur?.value ?? 0);
  const chosen = eligible.find((id) => id > cursor) ?? eligible[0]!;
  await tx.insert(settings).values({ key: CURSOR_KEY, value: chosen })
    .onConflictDoUpdate({ target: settings.key, set: { value: chosen } });
  return chosen;
}

const contactMatch = (table: typeof customers | typeof leads, contact: { phone: string | null; email: string }) => {
  const parts = [];
  if (contact.phone) parts.push(eq(table.phone, contact.phone));
  if (contact.email) parts.push(eq(sql`lower(${table.email})`, contact.email));
  return parts.length ? or(...parts)! : sql`false`;
};

/** BR-02 owner precedence: account owner → latest unrecalled matching lead owner → round robin. */
export async function leadOwner(tx: Tx, contact: { phone: string | null; email: string }, manual: unknown, now: number) {
  const [account] = await tx.select({ owner: customers.ownerId }).from(customers).where(contactMatch(customers, contact)).orderBy(asc(customers.id)).limit(1);
  if (await isActiveSales(tx, account?.owner)) return account!.owner!;
  const previous = await tx.select({ owner: leads.ownerId }).from(leads)
    .where(and(eq(leads.recalled, false), contactMatch(leads, contact))).orderBy(desc(leads.id));
  for (const p of previous) if (await isActiveSales(tx, p.owner)) return p.owner!;
  return assignSales(tx, manual, istDate(now));
}

/** Object-level scope (legacy `owned` + `leadFor`): Sales only their own; recalled leads Admin-only. */
export async function leadFor(tx: Tx, actor: Actor, id: unknown) {
  const [row] = await tx.select().from(leads).where(eq(leads.id, Number(id))).for('update');
  requireThat(row, 'Record unavailable', 404);
  requireThat(actor.role === 'Admin' || (actor.role === 'Sales' && row.ownerId === actor.id), 'Record unavailable', 404);
  requireThat(!row.recalled || actor.role === 'Admin', 'Record unavailable', 404);
  return row;
}

// ------------------------------------------------------------------ commands

export async function addLead({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const phone = phoneKey(data.phone);
  const ext = actor.role === 'Admin' ? clean(data.externalId) : '';
  if (ext) {
    const [existing] = await tx.select({ id: leads.id }).from(leads).where(eq(leads.externalId, ext));
    if (existing) return { id: existing.id, duplicate: true };
  }
  const email = clean(data.email).toLowerCase();
  requireThat(!email || EMAIL_RE.test(email), 'Enter a valid email address');
  const productRequirement = required(data.productRequirement, 'Product requirement').slice(0, 500);
  const owner = await leadOwner(tx, { phone, email }, actor.role === 'Sales' ? actor.id : data.owner, now);
  const source = actor.role === 'Admin' ? clean(data.source) || 'Manual' : 'Manual';
  const customerName = clean(data.customerName ?? data.name).slice(0, 200);
  const companyName = clean(data.companyName).slice(0, 200);
  const name = required(customerName || companyName, 'Customer or company name');
  const [stage] = await stageLabels(tx);
  const [lead] = await tx.insert(leads).values({
    serial: await nextSerial(tx, 'LEAD', now), name, customerName, companyName, phone, email, productRequirement,
    externalId: ext || null, ownerId: owner, stage: stage!, activityAt: new Date(now), createdAt: new Date(now), source,
  }).returning();
  await writeAudit(tx, actor, 'lead.add', lead!.id, now);
  if (actor.role === 'Sales' && lead!.ownerId !== actor.id) return { id: lead!.id, assignedToExistingSalesperson: true };
  return { id: lead!.id };
}

export async function setProductRequirement({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const lead = await leadFor(tx, actor, data.id);
  await tx.update(leads).set({ productRequirement: required(data.productRequirement, 'Product requirement').slice(0, 500), needsProductRequirement: false })
    .where(eq(leads.id, lead.id));
  await writeAudit(tx, actor, 'lead.productRequirement', lead.id, now);
  return { id: lead.id };
}

export async function assignLead({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin');
  const [lead] = await tx.select().from(leads).where(eq(leads.id, Number(data.id))).for('update');
  requireThat(lead, 'Record unavailable', 404);
  const owner = await assignSales(tx, data.owner, istDate(now));
  requireThat(owner, 'No eligible Sales users');
  await tx.update(leads).set({
    ownerId: owner, recalled: false, recallReason: null,
    ...(lead.recalled ? { activityAt: new Date(now) } : {}),
  }).where(eq(leads.id, lead.id));
  if (lead.customerId) await tx.update(customers).set({ ownerId: owner }).where(eq(customers.id, lead.customerId));
  await writeAudit(tx, actor, 'lead.assign', lead.id, now, JSON.stringify({ previousOwner: lead.ownerId, owner }));
  return { id: lead.id };
}

export async function logActivity({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const lead = await leadFor(tx, actor, data.id);
  const kind = data.kind as string;
  requireThat((ACTIVITY_KINDS as readonly string[]).includes(kind), 'Invalid activity');
  const qualifies = QUALIFYING.includes(kind);
  const remark = qualifies ? required(data.remark, 'Remark') : clean(data.remark);
  if (kind === 'Call' && data.request) {
    const [call] = await tx.select().from(callRequests).where(eq(callRequests.id, Number(data.request))).for('update');
    requireThat(call && call.userId === actor.id && call.leadId === lead.id && !call.completedAt, 'Call request unavailable', 404);
    await tx.update(callRequests).set({ completedAt: new Date(now) }).where(eq(callRequests.id, call.id));
  }
  const patch: Partial<typeof leads.$inferInsert> = {};
  if (data.stage) {
    requireThat(!lead.needsProductRequirement || data.stage === lead.stage, 'Add the product requirement before changing the stage');
    requireThat((await stageLabels(tx)).includes(String(data.stage)), 'Select a valid stage');
    patch.stage = String(data.stage);
  }
  if (data.followup) {
    const time = Date.parse(String(data.followup));
    requireThat(Number.isFinite(time), 'Enter a valid follow-up date and time');
    patch.followup = new Date(time);
  } else if (kind === 'Completed follow-up') {
    patch.followup = null;
  }
  // BR-03: only qualifying remarks renew the inactivity clock; opening, stage changes or scheduling do not.
  if (qualifies) patch.activityAt = new Date(now);
  if (Object.keys(patch).length) await tx.update(leads).set(patch).where(eq(leads.id, lead.id));
  const [activity] = await tx.insert(activities).values({ leadId: lead.id, userId: actor.id, kind, remark, createdAt: new Date(now) }).returning();
  await writeAudit(tx, actor, 'lead.activity', activity!.id, now);
  return { id: activity!.id };
}

export async function requestCall({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Sales');
  const lead = await leadFor(tx, actor, data.id);
  requireThat(lead.phone, 'A phone number is required to request a call');
  const [call] = await tx.insert(callRequests).values({ serial: await nextSerial(tx, 'CALL', now), leadId: lead.id, userId: actor.id, createdAt: new Date(now) }).returning();
  await writeAudit(tx, actor, 'call.request', call!.id, now);
  return { id: call!.id };
}

export async function saveStages({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin');
  const labels = data.labels;
  requireThat(Array.isArray(labels) && labels.length > 0 && labels.length < 60, 'Supply a list of stages');
  const suggested = labels.map((label) => required(label, 'Stage').slice(0, 80));
  requireThat(new Set(suggested).size === suggested.length, 'Duplicate stage');
  const before = await stageLabels(tx);
  const orphaned = await tx.select({ id: leads.id }).from(leads).where(notInArray(leads.stage, suggested)).limit(1);
  if (orphaned.length) {
    requireThat(suggested.includes(String(data.moveTo)), 'Choose a fallback for leads in removed stages');
    await tx.update(leads).set({ stage: String(data.moveTo) }).where(notInArray(leads.stage, suggested));
  }
  await tx.delete(leadStages);
  await tx.insert(leadStages).values(suggested.map((label, position) => ({ label, position })));
  await writeAudit(tx, actor, 'stage.save', null, now, JSON.stringify({ before, after: suggested }));
  return { ok: true };
}

/** Admin CSV import (server side of doc 03 `importLeads`): 1–500 mapped rows, csv:-prefixed external ids. */
export async function importLeads(ctx: Ctx, data: Record<string, unknown>) {
  allow(ctx.actor, 'Admin');
  const rows = data.rows;
  requireThat(Array.isArray(rows) && rows.length > 0 && rows.length <= 500, 'Supply 1–500 mapped rows');
  const results: { id?: number; duplicate?: boolean; error?: string; row: number }[] = [];
  for (const [index, row] of (rows as Record<string, unknown>[]).entries()) {
    const ext = clean(row?.externalId);
    // Each row is validated independently; a bad row is reported, not fatal (savepoint per row).
    try {
      const result = await ctx.tx.transaction(async (sp) => addLead({ ...ctx, tx: sp }, {
        ...row, externalId: ext ? 'csv:' + ext : '', source: 'Import', owner: data.owner,
      }));
      results.push({ ...result, row: index + 1 });
    } catch (error) {
      if (!(error instanceof Rejection)) throw error;
      results.push({ error: error.message, row: index + 1 });
    }
  }
  await writeAudit(ctx.tx, ctx.actor, 'lead.import', null, ctx.now, JSON.stringify({
    rows: results.length, duplicates: results.filter((r) => r.duplicate).length, errors: results.filter((r) => r.error).length,
  }));
  return { results };
}

/** IndiaMART Push API payload (doc 08 `importIndiaMartLead`). Idempotent on query id. */
export async function importIndiaMartLead(tx: Tx, input: Record<string, unknown>, now: number) {
  const item = input.RESPONSE as Record<string, unknown> | undefined;
  requireThat(Number(input.CODE) === 200 && item && typeof item === 'object' && !Array.isArray(item), 'Expected a successful IndiaMART lead payload', 400);
  const queryId = String(item.UNIQUE_QUERY_ID ?? '').trim();
  requireThat(/^\d{1,30}$/.test(queryId), 'Valid IndiaMART query ID required', 400);
  const externalId = 'indiamart:' + queryId;
  const [existing] = await tx.select({ id: leads.id }).from(leads).where(eq(leads.externalId, externalId));
  if (existing) return { id: existing.id, duplicate: true };
  const number = [item.SENDER_MOBILE, item.SENDER_PHONE, item.SENDER_MOBILE_ALT, item.SENDER_PHONE_ALT]
    .filter((v): v is string => typeof v === 'string').find((v) => /^\d{10,15}$/.test(v.replace(/\D/g, '')));
  const email = clean(item.SENDER_EMAIL).toLowerCase().slice(0, 254);
  const contact = { phone: number ? phoneKey(number) : null, email: EMAIL_RE.test(email) ? email : '' };
  requireThat(contact.phone || contact.email, 'Buyer phone or email required', 400);
  const productRequirement = clean(item.QUERY_PRODUCT_NAME).slice(0, 500);
  const customerName = clean(item.SENDER_NAME).slice(0, 200);
  const companyName = clean(item.SENDER_COMPANY).slice(0, 200);
  const [stage] = await stageLabels(tx);
  const [lead] = await tx.insert(leads).values({
    serial: await nextSerial(tx, 'LEAD', now), productRequirement, needsProductRequirement: !productRequirement,
    phone: contact.phone, email: contact.email, customerName, companyName, name: customerName || companyName || 'IndiaMART Buyer',
    externalId, source: 'IndiaMART', ownerId: await leadOwner(tx, contact, null, now), stage: stage!,
    activityAt: new Date(now), createdAt: new Date(now),
    enquiry: {
      company: companyName, product: clean(item.QUERY_PRODUCT_NAME).slice(0, 200), subject: clean(item.SUBJECT).slice(0, 240),
      message: clean(item.QUERY_MESSAGE).slice(0, 1600), city: clean(item.SENDER_CITY).slice(0, 100),
      state: clean(item.SENDER_STATE).slice(0, 100), type: clean(item.QUERY_TYPE).slice(0, 10), time: clean(item.QUERY_TIME).slice(0, 40),
    },
  }).returning();
  await writeAudit(tx, null, 'indiamart.leadReceived', lead!.id, now, externalId);
  return { id: lead!.id, duplicate: false };
}

// ------------------------------------------------------------------ jobs

/** BR-03: warn once per activity timestamp at ≥25 days, recall at ≥30 days. */
export async function leadInactivityJob(tx: Tx, now: number) {
  const warnBefore = new Date(now - 25 * DAY_MS);
  const stale = await tx.select().from(leads).where(and(eq(leads.recalled, false), lte(leads.activityAt, warnBefore)));
  for (const lead of stale) {
    await notify(tx, 'warn-' + lead.id + '-' + lead.activityAt.getTime(), lead.ownerId, 'Lead inactivity warning · ' + lead.name, now);
    if (now - lead.activityAt.getTime() >= 30 * DAY_MS) {
      const reason = '30 days without qualifying activity';
      await tx.update(leads).set({ recalled: true, recallReason: reason }).where(eq(leads.id, lead.id));
      await writeAudit(tx, null, 'lead.recall', lead.id, now, reason);
    }
  }
}

// ------------------------------------------------------------------ projection

export async function leadsView(tx: Tx, actor: Actor) {
  const admin = actor.role === 'Admin';
  const scope = admin ? eq(leads.recalled, false) : and(eq(leads.recalled, false), eq(leads.ownerId, actor.id));
  const visible = await tx.select().from(leads).where(scope).orderBy(desc(leads.id));
  const ids = visible.map((l) => l.id);
  return {
    leads: visible,
    recalled: admin ? await tx.select().from(leads).where(eq(leads.recalled, true)).orderBy(desc(leads.id)) : [],
    activities: ids.length ? await tx.select().from(activities).where(inArray(activities.leadId, ids)).orderBy(desc(activities.id)).limit(2000) : [],
    callRequests: await tx.select().from(callRequests)
      .where(and(eq(callRequests.userId, actor.id), isNull(callRequests.completedAt), ids.length ? inArray(callRequests.leadId, ids) : sql`false`)),
    salespeople: (await tx.select({ id: users.id, name: users.name, active: users.active }).from(users)
      .where(and(eq(users.role, 'Sales'), gt(users.id, 0)))).filter((u) => admin || u.id === actor.id),
  };
}
