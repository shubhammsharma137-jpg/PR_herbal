/**
 * Invoices (M11), dispatch and delivery (M12): doc 08 `invoice.issue`, `invoice.direct`,
 * `dispatch.record`, `dispatch.remark`, `delivery.confirm`.
 *
 * Invoices are immutable snapshots (DB trigger). Dispatch needs 100% of the order paid,
 * unless Admin records an override reason (BR-08).
 */
import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { dispatchRemarks, dispatches, estimateLines, estimates, invoiceLines, invoices, orders, users } from '../db/schema.js';
import { allow, writeAudit, type Ctx } from './context.js';
import { documentSalesperson, findCustomer, lineItems, snapshotFields } from './documents.js';
import { requireThat } from './errors.js';
import { advance } from './ledger.js';
import { orderFor, stageNotice } from './orders.js';
import type { Actor } from './roles.js';
import { nextSerial } from './serials.js';
import { required } from './text.js';
import { istDate } from './time.js';

/** Strict calendar date: YYYY-MM-DD that round-trips (rejects 2026-02-30). */
const validDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

/** Invoice an order whose production is complete, copying the final estimate's lines and details. */
export async function issueInvoice({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts');
  const order = await orderFor(tx, actor, data.id);
  const [already] = await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.orderId, order.id));
  requireThat(order.production === 'Complete' && order.status === 'Confirmed' && !already, 'Production must be complete and order must be uninvoiced');
  const [estimate] = await tx.select().from(estimates).where(eq(estimates.id, order.estimateId));
  requireThat(estimate, 'Record unavailable', 404);
  const lines = await tx.select().from(estimateLines).where(eq(estimateLines.estimateId, estimate.id)).orderBy(asc(estimateLines.position));
  const [invoice] = await tx.insert(invoices).values({
    serial: await nextSerial(tx, 'INV', now), orderId: order.id, customerId: order.customerId,
    salespersonId: order.salespersonId ?? estimate.salespersonId ?? null, total: order.total, details: estimate.details, createdAt: new Date(now),
  }).returning();
  await tx.insert(invoiceLines).values(lines.map(({ id: _id, estimateId: _e, ...line }) => ({ ...line, invoiceId: invoice!.id })));
  await tx.update(orders).set({ status: 'Invoiced' }).where(eq(orders.id, order.id));
  await stageNotice(tx, order, now, 'Invoice issued · ' + invoice!.serial);
  await writeAudit(tx, actor, 'invoice.issue', invoice!.id, now, JSON.stringify({ order: order.serial }));
  return { id: invoice!.id };
}

/** Standalone invoice without an order or lead (T17). A salesperson is required for scope. */
export async function directInvoice({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts');
  const customer = await findCustomer(tx, data.customer);
  const salespersonId = await documentSalesperson(tx, actor, data.salesperson, customer.ownerId);
  requireThat(salespersonId, 'Select a salesperson');
  const lines = await lineItems(tx, data.lines, true);
  const [invoice] = await tx.insert(invoices).values({
    serial: await nextSerial(tx, 'INV', now), orderId: null, customerId: customer.id, salespersonId,
    total: lines.reduce((s, l) => s + l.total, 0), details: { ...snapshotFields(data), buyerName: customer.name }, createdAt: new Date(now),
  }).returning();
  await tx.insert(invoiceLines).values(lines.map((l, position) => ({ ...l, position, invoiceId: invoice!.id })));
  await writeAudit(tx, actor, 'invoice.direct', invoice!.id, now);
  return { id: invoice!.id };
}

/** BR-08: Accounts dispatch at 100% verified payment; Admin may dispatch short with a reason. */
export async function recordDispatch({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts');
  const order = await orderFor(tx, actor, data.id);
  requireThat(order.status === 'Invoiced', 'An invoice is required before dispatch');
  let override: string | null = null;
  if ((await advance(tx, order.id)) < order.total) {
    allow(actor, 'Admin');
    override = required(data.reason, 'Dispatch override reason').slice(0, 500);
  }
  const courier = required(data.courier, 'Courier').slice(0, 120);
  const awb = required(data.awb, 'LR/AWB').slice(0, 120);
  const date = data.date ? String(data.date) : istDate(now);
  requireThat(validDate(date), 'Enter a valid dispatch date');
  const [row] = await tx.insert(dispatches).values({
    serial: await nextSerial(tx, 'DSP', now), orderId: order.id, courier, awb, date, override, createdAt: new Date(now),
  }).returning();
  await tx.update(orders).set({ status: 'Dispatched' }).where(eq(orders.id, order.id));
  await stageNotice(tx, order, now, 'Order dispatched · ' + row!.serial);
  await writeAudit(tx, actor, 'dispatch.record', row!.id, now, override ?? '');
  return { id: row!.id };
}

export async function remarkDispatch({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const [row] = await tx.select().from(dispatches).where(eq(dispatches.id, Number(data.id)));
  requireThat(row, 'Record unavailable', 404);
  await orderFor(tx, actor, row.orderId);
  const remark = required(data.remark, 'Remark').slice(0, 500);
  await tx.insert(dispatchRemarks).values({ dispatchId: row.id, userId: actor.id, remark, createdAt: new Date(now) });
  await writeAudit(tx, actor, 'dispatch.remark', row.id, now, remark);
  return { id: row.id };
}

export async function confirmDelivery({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts', 'Sales');
  const order = await orderFor(tx, actor, data.id);
  requireThat(order.status === 'Dispatched', 'Order must be dispatched');
  await tx.update(orders).set({ status: 'Delivered' }).where(eq(orders.id, order.id));
  await stageNotice(tx, order, now, 'Delivery confirmed · ' + order.serial);
  await writeAudit(tx, actor, 'delivery.confirm', order.id, now);
  return { id: order.id };
}

/** Invoice lines for visible invoices, and dispatches (with remarks) for visible orders. */
export async function fulfilmentView(tx: Tx, _actor: Actor, invoiceIds: number[], orderIds: number[]) {
  const lines = invoiceIds.length
    ? await tx.select().from(invoiceLines).where(inArray(invoiceLines.invoiceId, invoiceIds)).orderBy(asc(invoiceLines.invoiceId), asc(invoiceLines.position))
    : [];
  const rows = orderIds.length ? await tx.select().from(dispatches).where(inArray(dispatches.orderId, orderIds)).orderBy(desc(dispatches.id)) : [];
  const remarks = rows.length
    ? await tx.select({ id: dispatchRemarks.id, dispatchId: dispatchRemarks.dispatchId, remark: dispatchRemarks.remark, at: dispatchRemarks.createdAt, by: users.name })
      .from(dispatchRemarks).innerJoin(users, eq(users.id, dispatchRemarks.userId))
      .where(inArray(dispatchRemarks.dispatchId, rows.map((r) => r.id))).orderBy(asc(dispatchRemarks.id))
    : [];
  return {
    linesByInvoice: (id: number) => lines.filter((l) => l.invoiceId === id),
    dispatches: rows.map((r) => ({ ...r, remarks: remarks.filter((m) => m.dispatchId === r.id) })),
  };
}
