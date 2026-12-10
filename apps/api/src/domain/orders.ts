/**
 * Payments (M10) and orders (M07): receipts with maker-checker review, reversal, credit,
 * provisional → confirmed orders and the 50% production gate (doc 08, BR-06, BR-07).
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { allocations, customers, estimateLines, estimates, invoices, orders, receipts, users } from '../db/schema.js';
import { activeUsersWithRole, allow, notify, writeAudit, type Ctx } from './context.js';
import { canSeeDocument, findCustomer, owned } from './documents.js';
import { requireThat } from './errors.js';
import { gstLocation, validGstin } from './gst.js';
import { advance, applyReceipt, applyVerifiedCredit, invoiceDue, reverseReceipt, unappliedCredit } from './ledger.js';
import { parseInr } from './money.js';
import type { Actor } from './roles.js';
import { nextSerial } from './serials.js';
import { clean, required } from './text.js';
import { istDate } from './time.js';

type Order = typeof orders.$inferSelect;

export async function orderFor(tx: Tx, actor: Actor, id: unknown) {
  const [order] = await tx.select().from(orders).where(eq(orders.id, Number(id))).for('update');
  requireThat(order, 'Record unavailable', 404);
  requireThat(await canSeeDocument(tx, actor, order), 'Record unavailable', 404);
  return order;
}

/** Notify the order's salesperson (or account owner) and every active Admin, once per event key. */
export async function stageNotice(tx: Tx, order: Order, now: number, text: string) {
  const customer = await findCustomer(tx, order.customerId);
  const key = text + order.id;
  await notify(tx, key, order.salespersonId ?? customer.ownerId, text, now);
  for (const admin of await activeUsersWithRole(tx, 'Admin')) await notify(tx, key, admin.id, text, now);
}

// ------------------------------------------------------------------ payments

export async function recordPayment({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const order = data.order ? await orderFor(tx, actor, data.order) : null;
  const customer = await findCustomer(tx, order?.customerId ?? data.customer);
  if (!order) owned(actor, customer);
  requireThat(!order || !data.customer || Number(data.customer) === customer.id, 'The selected order belongs to another customer');
  const amount = parseInr(data.amount);
  const reference = required(data.reference, 'Payment reference').slice(0, 120);
  const today = istDate(now);
  const date = (data.date as string) || today;
  requireThat(/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && date <= today, 'Enter a valid payment date');
  requireThat(amount > 0, 'Payment must be positive');
  const [dup] = await tx.select({ id: receipts.id }).from(receipts).where(and(eq(receipts.customerId, customer.id),
    sql`lower(${receipts.reference}) = ${reference.toLowerCase()}`, sql`${receipts.status} <> 'Rejected'`));
  requireThat(!dup, 'Payment reference already recorded');
  const [row] = await tx.insert(receipts).values({
    serial: await nextSerial(tx, 'PAY', now), customerId: customer.id, orderId: order?.id ?? null, amount, reference,
    mode: required(data.mode, 'Payment mode').slice(0, 60), date, remark: clean(data.remark), status: 'Pending', recordedBy: actor.id, createdAt: new Date(now),
  }).returning();
  await writeAudit(tx, actor, 'payment.record', row!.id, now);
  return { id: row!.id };
}

/** Maker-checker: a different Admin/Accounts user verifies or rejects; verification allocates (BR-06). */
export async function reviewPayment({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts');
  const [receipt] = await tx.select().from(receipts).where(eq(receipts.id, Number(data.id))).for('update');
  requireThat(receipt, 'Record unavailable', 404);
  requireThat(receipt.status === 'Pending', 'Payment is already decided');
  requireThat(receipt.recordedBy !== actor.id, 'A different user must review the payment');
  const approve = data.approve === true;
  const detail = approve ? 'Verified' : required(data.reason, 'Rejection reason');
  const [updated] = await tx.update(receipts).set({ status: approve ? 'Verified' : 'Rejected', reviewerId: actor.id, reviewAt: new Date(now), reviewReason: detail })
    .where(eq(receipts.id, receipt.id)).returning();
  if (approve) await applyReceipt(tx, updated!, now);
  await writeAudit(tx, actor, 'payment.review', receipt.id, now, detail);
  return { id: receipt.id };
}

export async function reversePayment({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts');
  const [receipt] = await tx.select().from(receipts).where(eq(receipts.id, Number(data.id))).for('update');
  requireThat(receipt, 'Record unavailable', 404);
  requireThat(receipt.status === 'Verified', 'Only verified payments can be reversed');
  const reason = required(data.reason, 'Reversal reason');
  await reverseReceipt(tx, receipt.id, now);
  await tx.update(receipts).set({ status: 'Reversed', reversalReason: reason }).where(eq(receipts.id, receipt.id));
  await writeAudit(tx, actor, 'payment.reverse', receipt.id, now, reason);
  return { id: receipt.id };
}

export async function applyCredit({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const order = await orderFor(tx, actor, data.id);
  const before = await advance(tx, order.id);
  requireThat(['Provisional', 'Confirmed', 'Invoiced'].includes(order.status) && before < order.total, 'This order has no balance eligible for credit');
  const used = await applyVerifiedCredit(tx, order, now);
  requireThat(used > 0, 'No unapplied verified credit is available for this customer');
  await writeAudit(tx, actor, 'payment.applyCredit', order.id, now, JSON.stringify({ appliedToOrder: (await advance(tx, order.id)) - before }));
  return { id: order.id };
}

// ------------------------------------------------------------------ orders

export async function openOrder({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const [estimate] = await tx.select().from(estimates).where(eq(estimates.id, Number(data.estimate))).for('update');
  requireThat(estimate, 'Record unavailable', 404);
  requireThat(await canSeeDocument(tx, actor, estimate), 'Record unavailable', 404);
  requireThat(estimate.status === 'Final', 'Finalize the estimate first');
  const [existing] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.estimateId, estimate.id));
  requireThat(!existing, 'Estimate already has an order');
  const [row] = await tx.insert(orders).values({
    serial: await nextSerial(tx, 'ORD', now), estimateId: estimate.id, customerId: estimate.customerId, salespersonId: estimate.salespersonId,
    total: estimate.total, status: 'Provisional', production: 'Waiting', design: 'Waiting', createdAt: new Date(now),
  }).returning();
  await writeAudit(tx, actor, 'order.open', row!.id, now);
  return { id: row!.id };
}

export async function confirmOrder({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const order = await orderFor(tx, actor, data.id);
  requireThat(order.status === 'Provisional', 'Only provisional orders can be confirmed');
  if ((await advance(tx, order.id)) === 0) await applyVerifiedCredit(tx, order, now);
  const verifiedAdvance = await advance(tx, order.id);
  requireThat(verifiedAdvance > 0, 'A verified new-order advance is required after older invoice balances are covered.');
  const designSerial = order.designSerial ?? await nextSerial(tx, 'DSG', now);
  await tx.update(orders).set({ status: 'Confirmed', designSerial }).where(eq(orders.id, order.id));
  await stageNotice(tx, order, now, 'Order confirmed · ' + order.serial);
  await writeAudit(tx, actor, 'order.confirm', order.id, now, JSON.stringify({ verifiedAdvance }));
  return { id: order.id };
}

/** BR-07: Sales approves at ≥50% verified advance (after applying credit); Admin may override with a reason. */
export async function approveProduction({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const order = await orderFor(tx, actor, data.id);
  requireThat(order.status === 'Confirmed' && order.production === 'Waiting', 'Order must be confirmed and waiting');
  const override = actor.role === 'Admin' ? clean(data.reason) : '';
  let detail = override;
  if (!override) {
    allow(actor, 'Sales');
    const before = await advance(tx, order.id);
    if (before * 2 < order.total) await applyVerifiedCredit(tx, order, now);
    const paid = await advance(tx, order.id);
    requireThat(paid * 2 >= order.total, 'At least 50% verified new-order advance is required after applying available credit and older invoice balances.');
    detail = JSON.stringify({ verifiedAdvance: paid, creditApplied: paid - before });
  }
  await tx.update(orders).set({ production: 'Approved', startApproval: { by: actor.id, at: new Date(now).toISOString(), override: override || null } })
    .where(eq(orders.id, order.id));
  await stageNotice(tx, order, now, 'Production approved · ' + order.serial);
  await writeAudit(tx, actor, 'production.approve', order.id, now, detail);
  return { id: order.id };
}

// ------------------------------------------------------------------ projections

export async function partyForOrder(tx: Tx, order: Order) {
  const [estimate] = await tx.select().from(estimates).where(eq(estimates.id, order.estimateId));
  const customer = await findCustomer(tx, order.customerId);
  const details = (estimate?.details ?? {}) as Record<string, string>;
  const gstin = validGstin(details.gstin || customer.gstin);
  const [salesperson] = await tx.select({ name: users.name }).from(users)
    .where(and(eq(users.id, order.salespersonId ?? customer.ownerId ?? 0), eq(users.role, 'Sales')));
  return { name: details.buyerName || customer.name, reference: customer.serial, gstin, placeOfSupply: gstLocation(details.placeOfSupply, gstin).label, salespersonName: salesperson?.name ?? '' };
}

/** Orders, receipts and balances visible to Admin/Sales/Accounts (doc 12 `view`). */
export async function financeView(tx: Tx, actor: Actor) {
  const visible = async <T extends { salespersonId: number | null; customerId: number }>(rows: T[]) => {
    const out: T[] = [];
    for (const r of rows) if (await canSeeDocument(tx, actor, r)) out.push(r);
    return out;
  };
  const orderRows = await visible(await tx.select().from(orders).orderBy(desc(orders.id)));
  const ordersOut = [];
  for (const o of orderRows) ordersOut.push({ ...o, paid: await advance(tx, o.id), party: await partyForOrder(tx, o) });
  const orderIds = new Set(orderRows.map((o) => o.id));

  const allReceipts = await tx.select().from(receipts).orderBy(desc(receipts.id));
  const receiptRows = [];
  for (const r of allReceipts) {
    const own = actor.role !== 'Sales' || (await findCustomer(tx, r.customerId)).ownerId === actor.id;
    if (own || (r.orderId != null && orderIds.has(r.orderId))) receiptRows.push(r);
  }
  const ids = receiptRows.map((r) => r.id);
  const allocs = ids.length ? await tx.select().from(allocations).where(inArray(allocations.receiptId, ids)).orderBy(asc(allocations.id)) : [];

  const invoiceRows = await visible(await tx.select().from(invoices).orderBy(desc(invoices.id)));
  const invoicesOut = [];
  for (const inv of invoiceRows) invoicesOut.push({ ...inv, due: await invoiceDue(tx, inv) });

  // Per-customer balances: verified/pending totals, unapplied credit and invoice dues.
  const balances: Record<number, { verified: number; pending: number; credit: number; dues: number }> = {};
  const scoped = actor.role === 'Sales' ? await tx.select().from(customers).where(eq(customers.ownerId, actor.id)) : await tx.select().from(customers);
  for (const c of scoped) {
    const t = { verified: 0, pending: 0, credit: 0, dues: 0 };
    for (const r of await tx.select().from(receipts).where(eq(receipts.customerId, c.id))) {
      if (r.status === 'Verified') { t.verified += r.amount; t.credit += await unappliedCredit(tx, r.id); }
      else if (r.status === 'Pending') t.pending += r.amount;
    }
    for (const inv of await tx.select().from(invoices).where(eq(invoices.customerId, c.id))) t.dues += await invoiceDue(tx, inv);
    balances[c.id] = t;
  }
  return {
    orders: ordersOut,
    receipts: receiptRows.map((r) => ({ ...r, allocations: allocs.filter((a) => a.receiptId === r.id) })),
    invoices: invoicesOut,
    balances,
  };
}

/** Order lines for department queues: product snapshot only (doc 12 projections). */
export async function orderItems(tx: Tx, estimateId: number, withDescription: boolean) {
  const lines = await tx.select().from(estimateLines).where(eq(estimateLines.estimateId, estimateId)).orderBy(asc(estimateLines.position));
  return lines.map(({ productName, bottleName, boxName, quantity, description }) => ({ productName, bottleName, boxName, quantity, ...(withDescription ? { description } : {}) }));
}
