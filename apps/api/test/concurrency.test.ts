/**
 * Concurrency and exactly-once guarantees (doc 18: "high-volume concurrent receipts with
 * exactly-once ledger assertions", concurrent rollover allocation). Requests race through the
 * real serializable transaction + retry path.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import { allocations, dispatches, orders, receipts } from '../src/db/schema.js';
import { as, freshDb, makeUser } from './helpers.js';

let db: Db; let close: (() => Promise<void>) | undefined;
beforeEach(async () => { await close?.(); ({ db, close } = await freshDb()); });
afterAll(async () => { await close?.(); });

async function world() {
  const admin = as(db, await makeUser(db, 'Admin'));
  const sales = as(db, await makeUser(db, 'Sales'));
  const accounts = as(db, await makeUser(db, 'Accounts'));
  const { id: bottle } = await admin.run('packaging.add', { name: 'Bottle', kind: 'Bottle' });
  const { id: product } = await admin.run('product.add', { category: 'Juice', name: 'Giloy', packingSize: '500', bottle, boxType: 'No box' });
  await admin.run('price.set', { product, bottle, from: '1', floor: '0' });
  const { id: customer } = await sales.run('customer.add', { name: 'Verma Ayurveda', phone: '9829000001' });
  const order = async (rupees: number) => {
    const { id: estimate } = await sales.run('estimate.save', { customer, finalize: true, lines: [{ product, quantity: '1', rate: String(rupees), tax: '0' }] });
    return (await sales.run('order.open', { estimate })).id as number;
  };
  return { admin, sales, accounts, customer, order };
}

const settle = <T>(ps: Promise<T>[]) => Promise.allSettled(ps);
const ok = (r: PromiseSettledResult<unknown>[]) => r.filter((x) => x.status === 'fulfilled').length;

describe('exactly-once under concurrency', () => {
  it('verifying many receipts at once allocates each exactly once and never overfunds the order', async () => {
    const w = await world();
    const orderId = await w.order(1000);
    const ids: number[] = [];
    for (let i = 0; i < 12; i++) ids.push((await w.sales.run('payment.record', { order: orderId, amount: '150', mode: 'UPI', reference: 'R' + i })).id);
    const results = await settle(ids.map((id) => w.accounts.run('payment.review', { id, approve: true })));
    expect(ok(results)).toBe(12);

    const perReceipt = await db.select({ receipt: allocations.receiptId, sum: sql<string>`sum(${allocations.amount})` }).from(allocations).groupBy(allocations.receiptId);
    expect(perReceipt).toHaveLength(12);
    for (const r of perReceipt) expect(Number(r.sum)).toBe(15000); // each receipt fully allocated, once
    const [{ toOrder }] = await db.select({ toOrder: sql<string>`coalesce(sum(${allocations.amount}), 0)` }).from(allocations).where(eq(allocations.orderId, orderId)) as [{ toOrder: string }];
    expect(Number(toOrder)).toBe(100000); // capped at the order total
    const [{ credit }] = await db.select({ credit: sql<string>`coalesce(sum(${allocations.amount}), 0)` }).from(allocations)
      .where(sql`${allocations.orderId} is null and ${allocations.invoiceId} is null`) as [{ credit: string }];
    expect(Number(credit)).toBe(80000); // 12 × ₹150 − ₹1,000
  });

  it('the same receipt reviewed concurrently is decided once', async () => {
    const w = await world();
    const { id } = await w.sales.run('payment.record', { customer: w.customer, amount: '500', mode: 'UPI', reference: 'ONE' });
    const results = await settle(Array.from({ length: 6 }, () => w.accounts.run('payment.review', { id, approve: true })));
    expect(ok(results)).toBe(1);
    for (const r of results) if (r.status === 'rejected') expect(String(r.reason.message)).toMatch(/already decided|busy/);
    expect(await db.select().from(allocations).where(eq(allocations.receiptId, id))).toHaveLength(1);
    expect((await db.select().from(receipts).where(eq(receipts.id, id)))[0]!.status).toBe('Verified');
  });

  it('concurrent confirmations and dispatches happen once, with one Designing number', async () => {
    const w = await world();
    const orderId = await w.order(1000);
    const { id: r } = await w.sales.run('payment.record', { order: orderId, amount: '1000', mode: 'UPI', reference: 'FULL' });
    await w.accounts.run('payment.review', { id: r, approve: true });
    expect(ok(await settle(Array.from({ length: 5 }, () => w.sales.run('order.confirm', { id: orderId }))))).toBe(1);
    const [row] = await db.select().from(orders).where(eq(orders.id, orderId));
    expect(row!.designSerial).toBe('PR/DSG/26-27/0001');

    await w.sales.run('production.approve', { id: orderId });
    const production = as(db, await makeUser(db, 'Production'));
    await production.run('production.update', { id: orderId, stage: 'In Progress' });
    await production.run('production.update', { id: orderId, stage: 'Complete' });
    expect(ok(await settle(Array.from({ length: 4 }, () => w.accounts.run('invoice.issue', { id: orderId }))))).toBe(1);
    expect(ok(await settle(Array.from({ length: 4 }, () => w.accounts.run('dispatch.record', { id: orderId, courier: 'DTDC', awb: 'X' }))))).toBe(1);
    expect(await db.select().from(dispatches)).toHaveLength(1);
  });
});
