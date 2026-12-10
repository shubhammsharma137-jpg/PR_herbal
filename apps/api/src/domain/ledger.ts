/**
 * Receipt allocation ledger (BR-06, doc 08 `allocateBalance`, `applyReceipt`, `applyVerifiedCredit`).
 *
 * Every allocation row is signed paise and append-only:
 *   invoice set        → pays that invoice
 *   order set, no inv. → advance against that order
 *   both null          → unapplied customer credit (negative rows consume credit)
 * Reversals insert negated copies pointing at the original (DB trigger checks the negation).
 */
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { allocations, invoices, orders, receipts } from '../db/schema.js';

type Order = typeof orders.$inferSelect;
type Invoice = typeof invoices.$inferSelect;
type Receipt = typeof receipts.$inferSelect;

const sum = async (tx: Tx, where: ReturnType<typeof and>) =>
  Number((await tx.select({ s: sql<string>`coalesce(sum(${allocations.amount}), 0)` }).from(allocations).where(where))[0]!.s);

/** Signed allocations to an order (BR-07 "paid"). Pending/rejected receipts never allocate, reversed ones net to zero. */
export const advance = (tx: Tx, orderId: number) => sum(tx, eq(allocations.orderId, orderId));

/** Invoice due = total − invoice-linked allocations − unlinked same-order advances. */
export async function invoiceDue(tx: Tx, invoice: Pick<Invoice, 'id' | 'total' | 'orderId'>) {
  const paid = await sum(tx, invoice.orderId != null
    ? or(eq(allocations.invoiceId, invoice.id), and(eq(allocations.orderId, invoice.orderId), isNull(allocations.invoiceId)))
    : eq(allocations.invoiceId, invoice.id));
  return invoice.total - paid;
}

export const unappliedCredit = (tx: Tx, receiptId: number) =>
  sum(tx, and(eq(allocations.receiptId, receiptId), isNull(allocations.invoiceId), isNull(allocations.orderId)));

async function allocate(tx: Tx, receiptId: number, invoiceId: number | null, orderId: number | null, amount: number, now: number) {
  if (amount) await tx.insert(allocations).values({ receiptId, invoiceId, orderId, amount, createdAt: new Date(now) });
}

/** Oldest invoice dues first (by issue time then id), then the selected order up to its balance. Returns the remainder. */
export async function allocateBalance(tx: Tx, receipt: Receipt, opening: number, order: Order | null, now: number) {
  let remaining = opening;
  const list = await tx.select().from(invoices).where(eq(invoices.customerId, receipt.customerId)).orderBy(asc(invoices.createdAt), asc(invoices.id));
  for (const invoice of list) {
    if (!remaining) break;
    const amount = Math.min(remaining, Math.max(0, await invoiceDue(tx, invoice)));
    await allocate(tx, receipt.id, invoice.id, invoice.orderId, amount, now);
    remaining -= amount;
  }
  if (remaining && order) {
    const amount = Math.min(remaining, Math.max(0, order.total - await advance(tx, order.id)));
    await allocate(tx, receipt.id, null, order.id, amount, now);
    remaining -= amount;
  }
  return remaining;
}

/** On verification: allocate the full receipt; any remainder becomes customer credit. */
export async function applyReceipt(tx: Tx, receipt: Receipt, now: number) {
  const [order] = receipt.orderId ? await tx.select().from(orders).where(eq(orders.id, receipt.orderId)) : [];
  const remaining = await allocateBalance(tx, receipt, receipt.amount, order ?? null, now);
  await allocate(tx, receipt.id, null, null, remaining, now);
}

/** Spend verified unapplied credit (oldest receipts first) on older invoices, then this order. Returns paise used. */
export async function applyVerifiedCredit(tx: Tx, order: Order, now: number) {
  const list = await tx.select().from(receipts).where(and(eq(receipts.customerId, order.customerId), eq(receipts.status, 'Verified')))
    .orderBy(asc(receipts.date), asc(receipts.id));
  let total = 0;
  for (const receipt of list) {
    const credit = await unappliedCredit(tx, receipt.id);
    if (credit <= 0) continue;
    const used = credit - await allocateBalance(tx, receipt, credit, order, now);
    await allocate(tx, receipt.id, null, null, -used, now);
    total += used;
  }
  return total;
}

/** Compensating entries for every allocation of a receipt (doc 08 `payment.reverse`). */
export async function reverseReceipt(tx: Tx, receiptId: number, now: number) {
  const entries = await tx.select().from(allocations).where(eq(allocations.receiptId, receiptId)).orderBy(asc(allocations.id));
  for (const e of entries) {
    if (e.reversalOf != null) continue;
    await tx.insert(allocations).values({ receiptId, invoiceId: e.invoiceId, orderId: e.orderId, amount: -e.amount, reversalOf: e.id, createdAt: new Date(now) });
  }
}
