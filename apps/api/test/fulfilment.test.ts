import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import { audit, customers, dispatches, invoiceLines, invoices, notifications, orders } from '../src/db/schema.js';
import { as, freshDb, makeUser, T0 } from './helpers.js';

let db: Db; let close: (() => Promise<void>) | undefined;
beforeEach(async () => { await close?.(); ({ db, close } = await freshDb()); });
afterAll(async () => { await close?.(); });

async function world() {
  const adminUser = await makeUser(db, 'Admin');
  const salesUser = await makeUser(db, 'Sales', 'Riya Sales');
  const otherSalesUser = await makeUser(db, 'Sales', 'Arjun Sales');
  const admin = as(db, adminUser), sales = as(db, salesUser), otherSales = as(db, otherSalesUser);
  const accounts = as(db, await makeUser(db, 'Accounts'));
  const production = as(db, await makeUser(db, 'Production'));
  const dispatch = as(db, await makeUser(db, 'Dispatch'));
  const { id: bottle } = await admin.run('packaging.add', { name: 'Amber 500 ml', kind: 'Bottle' });
  const { id: product } = await admin.run('product.add', { category: 'Juice', name: 'Giloy', packingSize: '500', bottle, boxType: 'No box' });
  await admin.run('price.set', { product, bottle, from: '1', floor: '50' });
  const { id: customer } = await sales.run('customer.add', { name: 'Verma Ayurveda', phone: '9829000001' });
  const pay = async (rupees: number, extra: Record<string, unknown> = {}) => {
    const { id } = await sales.run('payment.record', { customer, amount: String(rupees), mode: 'NEFT', reference: 'UTR' + Math.random().toString(36).slice(2, 10), ...extra });
    await accounts.run('payment.review', { id, approve: true });
    return id as number;
  };
  /** Order for 10 × ₹100 + 12% GST = ₹1,120, advance paid, production complete. */
  const completed = async (advanceRupees = 560) => {
    const { id: estimate } = await sales.run('estimate.save', {
      customer, finalize: true, billing: '14 MI Road, Jaipur', placeOfSupply: '08-Rajasthan',
      lines: [{ product, quantity: '10', rate: '100', tax: '12', hsn: '21069099', unit: 'Btl', description: 'Batch on label' }],
    });
    const { id } = await sales.run('order.open', { estimate });
    await pay(advanceRupees, { order: id });
    await sales.run('order.confirm', { id });
    await sales.run('production.approve', { id });
    await production.run('production.update', { id, stage: 'In Progress' });
    await production.run('production.update', { id, stage: 'Complete' });
    return id as number;
  };
  return { adminUser, salesUser, admin, sales, otherSales, accounts, production, dispatch, customer, product, pay, completed };
}

const orderRow = async (id: number) => (await db.select().from(orders).where(eq(orders.id, id)))[0]!;

describe('invoices (M11)', () => {
  it('issues an immutable invoice snapshot once production is complete', async () => {
    const w = await world();
    const { id: estimate } = await w.sales.run('estimate.save', { customer: w.customer, finalize: true, lines: [{ product: w.product, quantity: '1', rate: '100', tax: '0' }] });
    const { id: early } = await w.sales.run('order.open', { estimate });
    await expect(w.accounts.run('invoice.issue', { id: early })).rejects.toThrow('Production must be complete and order must be uninvoiced');

    const id = await w.completed();
    await expect(w.sales.run('invoice.issue', { id })).rejects.toThrow('Access denied');
    await expect(w.production.run('invoice.issue', { id })).rejects.toThrow('Access denied');
    const { id: invoiceId } = await w.accounts.run('invoice.issue', { id });
    await expect(w.admin.run('invoice.issue', { id })).rejects.toThrow('Production must be complete and order must be uninvoiced');

    const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
    expect(inv).toMatchObject({ serial: 'INV/26-27/0001', orderId: id, customerId: w.customer, salespersonId: w.salesUser.id, total: 112000 });
    expect(inv!.details).toMatchObject({ buyerName: 'Verma Ayurveda', billing: '14 MI Road, Jaipur', placeOfSupply: '08-Rajasthan' });
    const lines = await db.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoiceId));
    expect(lines).toEqual([expect.objectContaining({ position: 0, quantity: 10, rate: 10000, base: 100000, tax: 12000, total: 112000, hsn: '21069099', description: 'Batch on label' })]);
    expect((await orderRow(id)).status).toBe('Invoiced');
    await expect(db.update(invoices).set({ total: 1 }).where(eq(invoices.id, invoiceId))).rejects.toThrow();
    await expect(db.execute(sql`delete from invoice_lines`)).rejects.toThrow();

    // Due nets the order advance; the next receipt pays the invoice first.
    const view = await w.sales.view();
    expect(view.invoices[0]).toMatchObject({ serial: 'INV/26-27/0001', due: 56000, lines: [expect.objectContaining({ quantity: 10 })] });
    await w.pay(560);
    expect((await w.sales.view()).invoices[0].due).toBe(0);
    const texts = (await db.select().from(notifications).where(eq(notifications.userId, w.salesUser.id))).map((n) => n.text);
    expect(texts).toContain('Invoice issued · INV/26-27/0001');
  });

  it('T17: direct invoices need no lead or order, respect assignment and carry their own balance', async () => {
    const w = await world();
    const line = { product: w.product, quantity: '2', rate: '100', tax: '0' };
    await expect(w.sales.run('invoice.direct', { customer: w.customer, lines: [line] })).rejects.toThrow('Access denied');
    await expect(w.accounts.run('invoice.direct', { customer: w.customer, lines: [{ ...line, rate: '40' }] })).rejects.toThrow('Net unit rate after discount is below the minimum');
    const orphan = (await db.insert(customers).values({ serial: 'PR/CUST/T/9', name: 'Walk-in Store', phone: '9829000009' }).returning())[0]!.id; // legacy account without owner
    await expect(w.accounts.run('invoice.direct', { customer: orphan, lines: [line] })).rejects.toThrow('Select a salesperson');

    const { id } = await w.accounts.run('invoice.direct', { customer: w.customer, lines: [line], gstin: '08abcde1234f1z5' });
    const { id: other } = await w.accounts.run('invoice.direct', { customer: orphan, salesperson: w.salesUser.id, lines: [line] });
    const rows = await db.select().from(invoices).orderBy(invoices.id);
    expect(rows.map((r) => [r.serial, r.orderId, r.salespersonId, r.total])).toEqual([
      ['INV/26-27/0001', null, w.salesUser.id, 20000], ['INV/26-27/0002', null, w.salesUser.id, 20000],
    ]);
    expect(rows[0]!.details).toMatchObject({ buyerName: 'Verma Ayurveda', gstin: '08ABCDE1234F1Z5' });
    // Assigned salesperson sees both; another salesperson sees neither.
    expect((await w.sales.view()).invoices.map((i: any) => i.id).sort()).toEqual([id, other].sort());
    expect((await w.otherSales.view()).invoices).toEqual([]);
    // A verified receipt pays the oldest standalone invoice first.
    await w.pay(250);
    const dues = Object.fromEntries((await w.accounts.view()).invoices.map((i: any) => [i.id, i.due]));
    expect(dues).toEqual({ [id]: 0, [other]: 20000 });
    // Repeat from an issued invoice creates a fresh draft estimate.
    const { id: repeat } = await w.sales.run('estimate.repeat', { invoice: id });
    expect((await w.sales.view()).estimates.find((e: any) => e.id === repeat)).toMatchObject({ status: 'Draft', total: 20000 });
  });
});

describe('dispatch and delivery (M12)', () => {
  it('T04: dispatch needs the invoice and 100% payment; Admin override needs a reason', async () => {
    const w = await world();
    const id = await w.completed(560);
    await expect(w.accounts.run('dispatch.record', { id, courier: 'Blue Dart', awb: 'A1' })).rejects.toThrow('An invoice is required before dispatch');
    await w.accounts.run('invoice.issue', { id });
    await expect(w.accounts.run('dispatch.record', { id, courier: 'Blue Dart', awb: 'A1' })).rejects.toThrow('Access denied'); // 50% only
    await expect(w.sales.run('dispatch.record', { id, courier: 'Blue Dart', awb: 'A1' })).rejects.toThrow('Access denied');
    await expect(w.admin.run('dispatch.record', { id, courier: 'Blue Dart', awb: 'A1' })).rejects.toThrow('Dispatch override reason is required');
    await expect(w.admin.run('dispatch.record', { id, courier: 'Blue Dart', awb: 'A1', reason: 'Balance on delivery', date: '2026-02-30' })).rejects.toThrow('Enter a valid dispatch date');
    await w.admin.run('dispatch.record', { id, courier: 'Blue Dart', awb: 'A1', reason: 'Balance on delivery' });
    const [d] = await db.select().from(dispatches);
    expect(d).toMatchObject({ serial: 'PR/DSP/26-27/0001', orderId: id, courier: 'Blue Dart', awb: 'A1', date: '2026-12-10', override: 'Balance on delivery' });
    expect((await orderRow(id)).status).toBe('Dispatched');
    await expect(w.admin.run('dispatch.record', { id, courier: 'X', awb: 'Y', reason: 'again' })).rejects.toThrow('An invoice is required before dispatch');

    // BR-06: the next receipt clears the first invoice's ₹560 balance before funding the new order.
    const full = await w.completed(1680);
    expect((await w.accounts.view()).invoices[0].due).toBe(0);
    await w.admin.run('invoice.issue', { id: full });
    await expect(w.accounts.run('dispatch.record', { id: full, courier: '  ', awb: 'B' })).rejects.toThrow('Courier is required');
    await w.accounts.run('dispatch.record', { id: full, courier: 'DTDC', awb: 'B2', date: '2026-12-11' });
    const rows = await db.select().from(dispatches).orderBy(dispatches.id);
    expect(rows[1]).toMatchObject({ serial: 'PR/DSP/26-27/0002', override: null, date: '2026-12-11' });
    const events = await db.select().from(audit).where(eq(audit.event, 'dispatch.record')).orderBy(audit.id);
    expect(events.map((e) => e.detail)).toEqual(['Balance on delivery', '']);
  });

  it('remarks by Sales/Admin in scope; delivery confirmed only after dispatch', async () => {
    const w = await world();
    const id = await w.completed(1120);
    await expect(w.sales.run('delivery.confirm', { id })).rejects.toThrow('Order must be dispatched');
    await w.accounts.run('invoice.issue', { id });
    const { id: dispatchId } = await w.accounts.run('dispatch.record', { id, courier: 'DTDC', awb: 'B2' });
    await expect(w.accounts.run('dispatch.remark', { id: dispatchId, remark: 'x' })).rejects.toThrow('Access denied');
    await expect(w.otherSales.run('dispatch.remark', { id: dispatchId, remark: 'x' })).rejects.toThrow('Record unavailable');
    await expect(w.sales.run('dispatch.remark', { id: dispatchId, remark: ' ' })).rejects.toThrow('Remark is required');
    await w.sales.run('dispatch.remark', { id: dispatchId, remark: 'Customer asked for evening delivery' });
    await expect(w.otherSales.run('delivery.confirm', { id })).rejects.toThrow('Record unavailable');
    await expect(w.dispatch.run('delivery.confirm', { id })).rejects.toThrow('Access denied');
    await w.sales.run('delivery.confirm', { id }, T0 + 86_400_000);
    expect((await orderRow(id)).status).toBe('Delivered');
    await expect(w.accounts.run('delivery.confirm', { id })).rejects.toThrow('Order must be dispatched');

    const v = await w.sales.view();
    expect(v.dispatches).toEqual([expect.objectContaining({ id: dispatchId, serial: 'PR/DSP/26-27/0001',
      remarks: [expect.objectContaining({ remark: 'Customer asked for evening delivery', by: 'Riya Sales' })] })]);
    expect((await w.otherSales.view()).dispatches).toEqual([]);
    // Dispatch desk sees the register without remarks or overrides.
    const desk = await w.dispatch.view();
    expect(desk.orders).toEqual([expect.objectContaining({ id, status: 'Delivered', ready: false })]);
    expect(JSON.stringify(desk)).not.toContain('evening delivery');
    const texts = (await db.select().from(notifications).where(eq(notifications.userId, w.salesUser.id))).map((n) => n.text);
    expect(texts).toEqual(expect.arrayContaining(['Order dispatched · PR/DSP/26-27/0001', 'Delivery confirmed · PR/ORD/26-27/0001']));
  });
});
