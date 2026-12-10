import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import { allocations, invoices, notifications, orders, receipts } from '../src/db/schema.js';
import { as, freshDb, makeUser } from './helpers.js';

let db: Db; let close: (() => Promise<void>) | undefined;
beforeEach(async () => { await close?.(); ({ db, close } = await freshDb()); });
afterAll(async () => { await close?.(); });

/** Admin + Sales + Accounts, one approved product with a ₹0 floor, one customer owned by Sales. */
async function world() {
  const adminUser = await makeUser(db, 'Admin');
  const salesUser = await makeUser(db, 'Sales');
  const accountsUser = await makeUser(db, 'Accounts');
  const admin = as(db, adminUser), sales = as(db, salesUser), accounts = as(db, accountsUser);
  const { id: bottle } = await admin.run('packaging.add', { name: 'Bottle', kind: 'Bottle' });
  const { id: product } = await admin.run('product.add', { category: 'Juice', name: 'Giloy', packingSize: '500', bottle, boxType: 'No box' });
  await admin.run('price.set', { product, bottle, from: '1', floor: '0' });
  const { id: customer } = await sales.run('customer.add', { name: 'Verma Ayurveda', phone: '9829000001' });
  /** Final estimate + provisional order for a rupee total. */
  const order = async (rupees: number) => {
    const { id: estimate } = await sales.run('estimate.save', { customer, finalize: true, lines: [{ product, quantity: '1', rate: String(rupees), tax: '0' }] });
    return (await sales.run('order.open', { estimate })).id as number;
  };
  /** Sales records, Accounts verifies. */
  const pay = async (rupees: number, extra: Record<string, unknown> = {}) => {
    const { id } = await sales.run('payment.record', { customer, amount: String(rupees), mode: 'NEFT', reference: 'UTR' + Math.random().toString(36).slice(2, 10), ...extra });
    await accounts.run('payment.review', { id, approve: true });
    return id as number;
  };
  /** Legacy invoice fixture (invoice issuance arrives in slice 6). */
  const invoice = async (rupees: number, at: string) => (await db.insert(invoices).values({ serial: 'INV/T/' + at, customerId: customer, salespersonId: salesUser.id, total: rupees * 100, details: {}, createdAt: new Date(at) }).returning())[0]!.id;
  const paid = async (orderId: number) => (await sales.view()).orders.find((o: any) => o.id === orderId).paid as number;
  return { adminUser, salesUser, accountsUser, admin, sales, accounts, customer, product, order, pay, invoice, paid };
}

describe('payments maker-checker (M10)', () => {
  it('records Pending, rejects self-review, needs a reason to reject, and blocks duplicate references', async () => {
    const { sales, accounts, admin, adminUser, customer } = await world();
    const { id } = await admin.run('payment.record', { customer, amount: '500', mode: 'UPI', reference: 'UTR1' });
    await expect(admin.run('payment.review', { id, approve: true })).rejects.toThrow('A different user must review the payment');
    await expect(sales.run('payment.review', { id, approve: true })).rejects.toThrow('Access denied');
    await expect(accounts.run('payment.review', { id, approve: false })).rejects.toThrow('Rejection reason is required');
    await expect(sales.run('payment.record', { customer, amount: '1', mode: 'UPI', reference: 'utr1' })).rejects.toThrow('Payment reference already recorded');
    await accounts.run('payment.review', { id, approve: false, reason: 'Not in bank statement' });
    await sales.run('payment.record', { customer, amount: '1', mode: 'UPI', reference: 'UTR1' }); // allowed after rejection
    await expect(sales.run('payment.record', { customer, amount: '0', mode: 'UPI', reference: 'X' })).rejects.toThrow('Payment must be positive');
    await expect(sales.run('payment.record', { customer, amount: '5', mode: 'UPI', reference: 'Y', date: '2099-01-01' })).rejects.toThrow('Enter a valid payment date');
    expect(adminUser.role).toBe('Admin');
  });
});

describe('allocation ledger (BR-06)', () => {
  it('T01 + doc 07 example: oldest invoice first, then the selected order, remainder as credit', async () => {
    const w = await world();
    await w.invoice(400, '2026-10-01T00:00:00Z');
    await w.invoice(300, '2026-11-01T00:00:00Z');
    const order = await w.order(1000);
    await w.pay(900, { order });
    expect(await w.paid(order)).toBe(20000);
    await w.pay(300, { order });
    expect(await w.paid(order)).toBe(50000);
    const view = await w.sales.view();
    expect(view.customers[0].dues).toBe(0);
    // Overpayment beyond the order balance stays as credit
    await w.pay(700, { order });
    expect(await w.paid(order)).toBe(100000);
    expect((await w.sales.view()).customers[0].paymentTotals.credit).toBe(20000);
  });

  it('T02: confirmation needs a verified advance; Sales production approval boundary is exactly 50%', async () => {
    const w = await world();
    const order = await w.order(1000);
    const { id: pending } = await w.sales.run('payment.record', { order, amount: '500', mode: 'UPI', reference: 'P1' });
    await expect(w.sales.run('order.confirm', { id: order })).rejects.toThrow('A verified new-order advance is required');
    await w.accounts.run('payment.review', { id: pending, approve: true });
    await w.sales.run('payment.record', { order, amount: '1', mode: 'UPI', reference: 'tiny' }); // unverified, ignored
    const o2 = await w.order(1001);
    await w.pay(500.5, { order: o2 });
    await w.sales.run('order.confirm', { id: order });
    await w.sales.run('order.confirm', { id: o2 });
    await w.sales.run('production.approve', { id: order }); // 500/1000 = exactly 50%
    const o3 = await w.order(1000);
    await w.pay(499.99, { order: o3 });
    await w.sales.run('order.confirm', { id: o3 });
    await expect(w.sales.run('production.approve', { id: o3 })).rejects.toThrow('At least 50% verified new-order advance');
    const [row] = await db.select().from(orders).where(eq(orders.id, order));
    expect(row).toMatchObject({ status: 'Confirmed', production: 'Approved' });
    expect(row!.designSerial).toBe('PR/DSG/26-27/0001');
    await expect(w.sales.run('order.confirm', { id: order })).rejects.toThrow('Only provisional orders can be confirmed');
  });

  it('T03 (approval part): Admin override needs a reason; Admin without reason is treated as Sales and denied', async () => {
    const w = await world();
    const order = await w.order(1000);
    await w.pay(100, { order });
    await w.sales.run('order.confirm', { id: order });
    await expect(w.admin.run('production.approve', { id: order })).rejects.toThrow('Access denied');
    await w.admin.run('production.approve', { id: order, reason: 'Trusted repeat customer' });
    const [row] = await db.select().from(orders).where(eq(orders.id, order));
    expect((row!.startApproval as any).override).toBe('Trusted repeat customer');
    // Order stage notices reach the salesperson and Admin, once each
    const notes = await db.select().from(notifications);
    expect(notes.filter((n) => n.text.startsWith('Production approved')).map((n) => n.userId).sort()).toEqual([w.adminUser.id, w.salesUser.id].sort());
  });

  it('T11: confirmation applies verified credit after older invoices, without double spending', async () => {
    const w = await world();
    await w.pay(1000); // credit ₹1,000
    await w.invoice(600, '2026-11-01T00:00:00Z'); // older due arrives later
    const a = await w.order(1000);
    const b = await w.order(1000);
    await w.sales.run('order.confirm', { id: a });
    expect(await w.paid(a)).toBe(40000); // ₹600 to invoice, ₹400 to order A
    await expect(w.sales.run('order.confirm', { id: b })).rejects.toThrow('A verified new-order advance is required');
    expect(await w.paid(b)).toBe(0);
    await expect(w.sales.run('payment.applyCredit', { id: b })).rejects.toThrow('No unapplied verified credit');
    // The ledger nets: every rupee of the receipt is accounted for exactly once
    const [{ s }] = await db.select({ s: sql<string>`sum(amount)` }).from(allocations) as [{ s: string }];
    expect(Number(s)).toBe(100000);
  });

  it('T18: production combines several verified receipts, ignoring pending and reversed funds', async () => {
    const w = await world();
    const order = await w.order(1000);
    await w.pay(200, { order });
    await w.pay(200, { order });
    const reversed = await w.pay(300, { order });
    await w.sales.run('payment.record', { order, amount: '400', mode: 'UPI', reference: 'PENDING' });
    await w.sales.run('order.confirm', { id: order });
    expect(await w.paid(order)).toBe(70000);
    await w.accounts.run('payment.reverse', { id: reversed, reason: 'Cheque bounced' });
    expect(await w.paid(order)).toBe(40000);
    await expect(w.sales.run('production.approve', { id: order })).rejects.toThrow('At least 50%');
    await w.pay(100, { order });
    await w.sales.run('production.approve', { id: order });
    const [r] = await db.select().from(receipts).where(eq(receipts.id, reversed));
    expect(r).toMatchObject({ status: 'Reversed', reversalReason: 'Cheque bounced' });
    await expect(w.accounts.run('payment.reverse', { id: reversed, reason: 'again' })).rejects.toThrow('Only verified payments can be reversed');
  });

  it('applies customer credit on demand to older invoices first, then the order', async () => {
    const w = await world();
    const order = await w.order(1000);
    await w.pay(800);
    await w.invoice(300, '2026-11-01T00:00:00Z');
    await w.sales.run('payment.applyCredit', { id: order });
    expect(await w.paid(order)).toBe(50000);
    expect((await w.sales.view()).customers[0]).toMatchObject({ dues: 0, paymentTotals: { verified: 80000, pending: 0, credit: 0 } });
  });

  it('the database refuses ledger edits and forged reversals', async () => {
    const w = await world();
    const order = await w.order(1000);
    const receipt = await w.pay(100, { order });
    const [entry] = await db.select().from(allocations);
    await expect(db.update(allocations).set({ amount: 1 })).rejects.toThrow();
    await expect(db.delete(allocations)).rejects.toThrow();
    await expect(db.insert(allocations).values({ receiptId: receipt, orderId: order, amount: -5000, reversalOf: entry!.id })).rejects.toThrow();
  });
});

describe('order scope', () => {
  it('another salesperson cannot see, pay against or confirm the order', async () => {
    const w = await world();
    const order = await w.order(1000);
    const other = as(db, await makeUser(db, 'Sales', 'Other Sales'));
    expect((await other.view()).orders).toHaveLength(0);
    await expect(other.run('order.confirm', { id: order })).rejects.toThrow('Record unavailable');
    await expect(other.run('payment.record', { order, amount: '1', mode: 'UPI', reference: 'z' })).rejects.toThrow('Record unavailable');
    await expect(w.sales.run('order.open', { estimate: 999 })).rejects.toThrow('Record unavailable');
  });

  it('one order per final estimate; drafts cannot open orders', async () => {
    const w = await world();
    const { id: draft } = await w.sales.run('estimate.save', { customer: w.customer, lines: [{ product: w.product, quantity: '1', rate: '10' }] });
    await expect(w.sales.run('order.open', { estimate: draft })).rejects.toThrow('Finalize the estimate first');
    const { id: fin } = await w.sales.run('estimate.save', { customer: w.customer, finalize: true, lines: [{ product: w.product, quantity: '1', rate: '10' }] });
    await w.sales.run('order.open', { estimate: fin });
    await expect(w.sales.run('order.open', { estimate: fin })).rejects.toThrow('Estimate already has an order');
  });
});
