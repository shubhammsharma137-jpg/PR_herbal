/**
 * Daily sales reports (M14), leave (M15) and the IST report/summary jobs (M16).
 * doc 08 `report.submit`, `leave.*`, `missingReport`, `jobs`; doc 15 schedule.
 */
import { and, desc, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { audit, leads, leaves, reports, users } from '../db/schema.js';
import { activeUsersWithRole, allow, notify, writeAudit, type Ctx } from './context.js';
import { requireThat } from './errors.js';
import type { Actor } from './roles.js';
import { nextSerial } from './serials.js';
import { clean, required } from './text.js';
import { dateAgo, IST_OFFSET_MS, isWorkday, istDate, istTime, DAY_MS } from './time.js';

/** Audit events counted on a daily report (legacy order). */
export const REPORT_EVENTS = ['lead.activity', 'estimate.save', 'order.open', 'order.confirm', 'payment.record'] as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (d: unknown): d is string =>
  typeof d === 'string' && DATE_RE.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

/** Approved leave periods for a user, as [start, end] date strings. */
async function approvedLeave(tx: Tx, userId: number) {
  return tx.select({ start: leaves.start, end: leaves.end }).from(leaves).where(and(eq(leaves.userId, userId), eq(leaves.status, 'Approved')));
}
const covered = (periods: { start: string; end: string }[], date: string) => periods.some((p) => p.start <= date && p.end >= date);

/**
 * Newest past workday (Mon–Sat) since `reportFrom` with no report and no approved leave,
 * or null. Only Sales are gated (legacy `missingReport`).
 */
export async function missingReport(tx: Tx, actor: Actor, now: number): Promise<string | null> {
  if (actor.role !== 'Sales') return null;
  const today = istDate(now);
  if (!actor.reportFrom || actor.reportFrom >= today) return null;
  const done = new Set((await tx.select({ date: reports.date }).from(reports).where(eq(reports.userId, actor.id))).map((r) => r.date));
  const away = await approvedLeave(tx, actor.id);
  for (let date = dateAgo(today, 1); date >= actor.reportFrom; date = dateAgo(date, 1)) {
    if (isWorkday(date) && !covered(away, date) && !done.has(date)) return date;
  }
  return null;
}

/** Start and end instants of an IST calendar day. */
const istDay = (date: string) => {
  const start = new Date(Date.parse(date + 'T00:00:00Z') - IST_OFFSET_MS);
  return { start, end: new Date(start.getTime() + DAY_MS) };
};

export async function submitReport({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Sales');
  const today = istDate(now);
  const missing = await missingReport(tx, actor, now);
  const date = data.date ? String(data.date) : missing ?? today;
  requireThat(date === today || date === missing, 'Submit the currently required report');
  const [existing] = await tx.select({ id: reports.id }).from(reports).where(and(eq(reports.userId, actor.id), eq(reports.date, date)));
  requireThat(!covered(await approvedLeave(tx, actor.id), date) && !existing, 'Report already submitted or leave exempt');
  const summary = required(data.summary, 'Work summary').slice(0, 2000);
  const { start, end } = istDay(date);
  const events = await tx.select({ event: audit.event, n: sql<number>`count(*)::int` }).from(audit)
    .where(and(eq(audit.actorId, actor.id), gte(audit.createdAt, start), lt(audit.createdAt, end), inArray(audit.event, [...REPORT_EVENTS])))
    .groupBy(audit.event);
  const counts = Object.fromEntries(REPORT_EVENTS.map((e) => [e, events.find((r) => r.event === e)?.n ?? 0]));
  const [row] = await tx.insert(reports).values({
    serial: await nextSerial(tx, 'RPT', now), userId: actor.id, date, summary, pending: clean(data.pending).slice(0, 2000), counts, createdAt: new Date(now),
  }).returning();
  await writeAudit(tx, actor, 'report.submit', row!.id, now, date);
  return { id: row!.id };
}

/** Sales request leave (Pending); Admin marks leave for a Sales user (Approved). */
async function addLeave({ tx, actor, now }: Ctx, data: Record<string, unknown>, mark: boolean) {
  allow(actor, mark ? 'Admin' : 'Sales');
  let userId = actor.id;
  if (mark) {
    const [user] = await tx.select().from(users).where(eq(users.id, Number(data.user)));
    requireThat(user, 'Record unavailable', 404);
    requireThat(user.role === 'Sales', 'Leave is for Sales users');
    userId = user.id;
  }
  requireThat(validDate(data.start) && validDate(data.end) && data.start <= data.end, 'Enter a valid leave period');
  const reason = required(data.reason, 'Reason').slice(0, 500);
  const [row] = await tx.insert(leaves).values({
    serial: await nextSerial(tx, 'LV', now), userId, start: data.start as string, end: data.end as string,
    status: mark ? 'Approved' : 'Pending', reason, createdAt: new Date(now),
  }).returning();
  await writeAudit(tx, actor, mark ? 'leave.mark' : 'leave.request', row!.id, now);
  if (!mark) for (const admin of await activeUsersWithRole(tx, 'Admin')) await notify(tx, 'leave-' + row!.id, admin.id, 'Leave request · ' + actor.name + ' · ' + row!.start + ' to ' + row!.end, now);
  return { id: row!.id };
}
export const requestLeave = (ctx: Ctx, data: Record<string, unknown>) => addLeave(ctx, data, false);
export const markLeave = (ctx: Ctx, data: Record<string, unknown>) => addLeave(ctx, data, true);

export async function reviewLeave({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin');
  const [row] = await tx.select().from(leaves).where(eq(leaves.id, Number(data.id))).for('update');
  requireThat(row, 'Record unavailable', 404);
  requireThat(row.status === 'Pending', 'Leave is already decided');
  const status = data.approve === true ? 'Approved' as const : 'Rejected' as const;
  await tx.update(leaves).set({ status }).where(eq(leaves.id, row.id));
  await notify(tx, 'leave-review-' + row.id, row.userId, 'Leave ' + status.toLowerCase() + ' · ' + row.start + ' to ' + row.end, now);
  await writeAudit(tx, actor, 'leave.review', row.id, now, status);
  return { id: row.id };
}

export async function peopleView(tx: Tx, actor: Actor) {
  const admin = actor.role === 'Admin';
  return {
    leaves: await tx.select().from(leaves).where(admin ? undefined : eq(leaves.userId, actor.id)).orderBy(desc(leaves.id)),
    reports: await tx.select().from(reports).where(admin ? undefined : eq(reports.userId, actor.id)).orderBy(desc(reports.date), desc(reports.id)).limit(500),
  };
}

/**
 * IST schedule (doc 15): 17:30 workday "Daily report is due" to Sales without a report;
 * 18:00 Admin "Missing reports" (workday) and "Overdue follow-ups"; 19:00 workday
 * "Sales performance". Notification keys make each notice once per day.
 */
export async function reportJobs(tx: Tx, now: number) {
  const today = istDate(now);
  const time = istTime(now);
  const workday = isWorkday(today);
  const sales = [];
  for (const user of await activeUsersWithRole(tx, 'Sales')) {
    if (!covered(await approvedLeave(tx, user.id), today)) sales.push(user);
  }
  const reported = new Set((await tx.select({ userId: reports.userId }).from(reports).where(eq(reports.date, today))).map((r) => r.userId));
  const missing = sales.filter((u) => !reported.has(u.id));
  if (workday && time >= '17:30') for (const user of missing) await notify(tx, 'report-' + today, user.id, 'Daily report is due', now);
  const admins = await activeUsersWithRole(tx, 'Admin');
  if (!admins.length) return;
  if (time >= '18:00') {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(leads)
      .where(and(eq(leads.recalled, false), isNotNull(leads.followup), lt(leads.followup, new Date(now)))) as [{ n: number }];
    for (const admin of admins) {
      if (workday) await notify(tx, 'missing-' + today, admin.id, 'Missing reports · ' + (missing.map((u) => u.name).join(', ') || 'None'), now);
      await notify(tx, 'overdue-' + today, admin.id, 'Overdue follow-ups · ' + n, now);
    }
  }
  if (workday && time >= '19:00') {
    for (const admin of admins) await notify(tx, 'performance-' + today, admin.id, 'Sales performance · ' + (sales.length - missing.length) + '/' + sales.length + ' reports received', now);
  }
}
