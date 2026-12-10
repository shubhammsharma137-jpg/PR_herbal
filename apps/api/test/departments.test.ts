import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import { audit, dispatches, invoices, notifications, orders } from '../src/db/schema.js';
import { as, freshDb, makeUser } from './helpers.js';

let db: Db; let close: (() => Promise<void>) | undefined;
beforeEach(async () => { await close?.(); ({ db, close } = await freshDb()); });
afterAll(async () => { await close?.(); });

const PHONE = '9829000001';
const EMAIL = 'buyer@verma.example';

/** Admin, Sales, Accounts and the three departments; one customer with contact details. */
async function world() {
  const adminUser = await makeUser(db, 'Admin');
  const salesUser = await makeUser(db, 'Sales', 'Riya Sales');
  const admin = as(db, adminUser), sales = as(db, salesUser);
  const accounts = as(db, await makeUser(db, 'Accounts'));
  const designing = as(db, await makeUser(db, 'Designing'));
  const production = as(db, await makeUser(db, 'Production'));
  const dispatch = as(db, await makeUser(db, 'Dispatch'));
  const { id: bottle } = await admin.run('packaging.add', { name: 'Amber 500 ml', kind: 'Bottle' });
  const { id: product } = await admin.run('product.add', { category: 'Juice', name: 'Giloy', packingSize: '500', bottle, boxType: 'No box' });
  await admin.run('price.set', { product, bottle, from: '1', floor: '0' });
  const { id: customer } = await sales.run('customer.add', { name: 'Verma Ayurveda', phone: PHONE, email: EMAIL, gstin: '08ABCDE1234F1Z5' });
  /** Final estimate → order → verified advance → confirmed. */
  const confirmed = async (rupees: number, advanceRupees: number) => {
    const { id: estimate } = await sales.run('estimate.save', {
      customer, finalize: true, lines: [{ product, quantity: '1', rate: String(rupees), tax: '0', description: 'Print batch no. on label' }],
    });
    const { id } = await sales.run('order.open', { estimate });
    const { id: receipt } = await sales.run('payment.record', { order: id, amount: String(advanceRupees), mode: 'NEFT', reference: 'UTR' + id + Math.random().toString(36).slice(2, 8) });
    await accounts.run('payment.review', { id: receipt, approve: true });
    await sales.run('order.confirm', { id });
    return id as number;
  };
  return { adminUser, salesUser, admin, sales, accounts, designing, production, dispatch, customer, product, confirmed };
}

const row = async (id: number) => (await db.select().from(orders).where(eq(orders.id, id)))[0]!;

describe('production queue (M09)', () => {
  it('T03: department access is confined to each queue', async () => {
    const w = await world();
    const id = await w.confirmed(1000, 500);
    await expect(w.production.run('production.approve', { id })).rejects.toThrow('Access denied');
    await expect(w.designing.run('production.update', { id, stage: 'In Progress' })).rejects.toThrow('Access denied');
    await expect(w.production.run('design.update', { id, stage: 'Design Complete' })).rejects.toThrow('Access denied');
    for (const actor of [w.sales, w.accounts, w.dispatch]) {
      await expect(actor.run('production.update', { id, stage: 'In Progress' })).rejects.toThrow('Access denied');
      await expect(actor.run('design.update', { id, stage: 'Design Complete' })).rejects.toThrow('Access denied');
    }
    await expect(w.production.run('stock.set', { name: 'Labels', unit: 'pcs', available: '10' })).rejects.toThrow('Access denied');
  });

  it('follows Approved → In Progress ⇄ Hold → Complete, with a reason for Hold', async () => {
    const w = await world();
    const id = await w.confirmed(1000, 500);
    await expect(w.production.run('production.update', { id, stage: 'In Progress' })).rejects.toThrow('Invalid production transition'); // still Waiting
    await w.sales.run('production.approve', { id });
    await expect(w.production.run('production.update', { id, stage: 'Complete' })).rejects.toThrow('Invalid production transition');
    await expect(w.production.run('production.update', { id, stage: 'Waiting' })).rejects.toThrow('Invalid production transition');
    await expect(w.production.run('production.update', { id, stage: 'Hold' })).rejects.toThrow('Hold reason is required');
    await w.production.run('production.update', { id, stage: 'Hold', reason: '  Awaiting amber bottles ' });
    expect(await row(id)).toMatchObject({ production: 'Hold', holdReason: 'Awaiting amber bottles' });
    await expect(w.production.run('production.update', { id, stage: 'Complete' })).rejects.toThrow('Invalid production transition');
    await w.production.run('production.update', { id, stage: 'In Progress' });
    expect(await row(id)).toMatchObject({ production: 'In Progress', holdReason: '' });
    await w.admin.run('production.update', { id, stage: 'Complete' });
    expect((await row(id)).production).toBe('Complete');
    await expect(w.production.run('production.update', { id, stage: 'Hold', reason: 'x' })).rejects.toThrow('Invalid production transition');

    const events = await db.select().from(audit).where(eq(audit.event, 'production.update'));
    expect(events.map((e) => JSON.parse(e.detail))).toEqual([
      { from: 'Approved', to: 'Hold', reason: 'Awaiting amber bottles' },
      { from: 'Hold', to: 'In Progress' },
      { from: 'In Progress', to: 'Complete' },
    ]);
    const notes = await db.select().from(notifications).where(eq(notifications.userId, w.salesUser.id));
    expect(notes.map((n) => n.text)).toEqual(expect.arrayContaining(['Production Hold · PR/ORD/26-27/0001', 'Production Complete · PR/ORD/26-27/0001']));
  });

  it('starting work re-checks the 50% advance unless Admin overrode the start', async () => {
    const w = await world();
    const low = await w.confirmed(1000, 100);
    await w.admin.run('production.approve', { id: low, reason: 'Long-standing distributor' });
    await w.production.run('production.update', { id: low, stage: 'In Progress' }); // override carries through

    const ok = await w.confirmed(1000, 500);
    await w.sales.run('production.approve', { id: ok });
    // The advance is reversed after approval: work may not start any more.
    const [receipt] = (await w.sales.view()).receipts.filter((r: any) => r.orderId === ok);
    await w.accounts.run('payment.reverse', { id: receipt.id, reason: 'Cheque bounced' });
    await expect(w.production.run('production.update', { id: ok, stage: 'In Progress' })).rejects.toThrow('Production advance is below 50%');
    await w.production.run('production.update', { id: ok, stage: 'Hold', reason: 'Payment reversed' });
  });
});

describe('designing queue (M08)', () => {
  it('advances one step at a time, only after confirmation', async () => {
    const w = await world();
    const { id: estimate } = await w.sales.run('estimate.save', { customer: w.customer, finalize: true, lines: [{ product: w.product, quantity: '1', rate: '100', tax: '0' }] });
    const { id: provisional } = await w.sales.run('order.open', { estimate });
    await expect(w.designing.run('design.update', { id: provisional, stage: 'Design Complete' })).rejects.toThrow('Invalid design transition');

    const id = await w.confirmed(1000, 100); // design runs in parallel: no production approval needed
    await expect(w.designing.run('design.update', { id, stage: 'Label Mailed' })).rejects.toThrow('Invalid design transition');
    await w.designing.run('design.update', { id, stage: 'Design Complete', remark: 'Approved by client on call' });
    await w.designing.run('design.update', { id, stage: 'Label Mailed' });
    await w.admin.run('design.update', { id, stage: 'Label Received' });
    await expect(w.designing.run('design.update', { id, stage: 'Label Received' })).rejects.toThrow('Invalid design transition');
    const r = await row(id);
    expect(r).toMatchObject({ design: 'Label Received', production: 'Waiting', designSerial: 'PR/DSG/26-27/0001' });
    const [first] = await db.select().from(audit).where(eq(audit.event, 'design.update')).orderBy(audit.id);
    expect(JSON.parse(first!.detail)).toEqual({ from: 'Waiting', to: 'Design Complete', remark: 'Approved by client on call' });
    const texts = (await db.select().from(notifications).where(eq(notifications.userId, w.salesUser.id))).map((n) => n.text);
    expect(texts).toContain('Label Received · PR/DSG/26-27/0001');
  });

  it('T15: each confirmed job gets its own Designing number and keeps its order reference', async () => {
    const w = await world();
    const a = await w.confirmed(100, 10);
    const b = await w.confirmed(100, 10);
    const queue = (await w.designing.view()).orders;
    expect(queue.map((o: any) => [o.serial, o.designSerial])).toEqual([
      ['PR/ORD/26-27/0002', 'PR/DSG/26-27/0002'],
      ['PR/ORD/26-27/0001', 'PR/DSG/26-27/0001'],
    ]);
    expect(queue.map((o: any) => o.id)).toEqual([b, a]);
  });
});

describe('safe projections (doc 12)', () => {
  it('T19: Designing and Production get scoped party data, no contacts, prices or payments', async () => {
    const w = await world();
    const id = await w.confirmed(1000, 500);
    const { id: estimate } = await w.sales.run('estimate.save', { customer: w.customer, finalize: true, lines: [{ product: w.product, quantity: '1', rate: '100', tax: '0' }] });
    await w.sales.run('order.open', { estimate }); // provisional: hidden from departments

    const d = await w.designing.view();
    expect(Object.keys(d).sort()).toEqual(['gate', 'me', 'modules', 'notifications', 'orders']);
    expect(d.orders).toEqual([{
      id, serial: 'PR/ORD/26-27/0001', designSerial: 'PR/DSG/26-27/0001', design: 'Waiting',
      party: { name: 'Verma Ayurveda', reference: 'PR/CUST/26-27/0001', gstin: '08ABCDE1234F1Z5', placeOfSupply: '08-Rajasthan', salespersonName: 'Riya Sales' },
      items: [{ productName: expect.stringContaining('Giloy'), bottleName: 'Amber 500 ml', boxName: null, quantity: 1 }],
    }]);

    const p = await w.production.view();
    expect(Object.keys(p).sort()).toEqual(['gate', 'me', 'modules', 'notifications', 'orders', 'stock']);
    expect(p.orders).toEqual([{
      id, serial: 'PR/ORD/26-27/0001', clientName: 'Verma Ayurveda', salespersonName: 'Riya Sales', production: 'Waiting', holdReason: '',
      items: [{ productName: expect.stringContaining('Giloy'), bottleName: 'Amber 500 ml', boxName: null, quantity: 1, description: 'Print batch no. on label' }],
    }]);
    for (const payload of [JSON.stringify(d), JSON.stringify(p)]) {
      expect(payload).not.toContain(PHONE);
      expect(payload).not.toContain(EMAIL);
      expect(payload).not.toMatch(/"(total|paid|rate|amount|receipts|invoices|customers)"/);
    }
  });

  it('T19: Dispatch sees invoiced orders with readiness and dispatch rows, nothing else', async () => {
    const w = await world();
    const unpaid = await w.confirmed(1000, 500);
    const paid = await w.confirmed(1000, 1000);
    await w.confirmed(1000, 500); // confirmed only: not visible to Dispatch
    // Invoice issuance and dispatch commands land in slice 6; fixtures stand in for them here.
    for (const id of [unpaid, paid]) {
      await db.insert(invoices).values({ serial: 'INV/T/' + id, orderId: id, customerId: w.customer, salespersonId: w.salesUser.id, total: 100000, details: {} });
      await db.update(orders).set({ status: 'Invoiced' }).where(eq(orders.id, id));
    }
    await db.insert(dispatches).values({ serial: 'PR/DSP/26-27/0001', orderId: paid, courier: 'Blue Dart', awb: 'AWB123', date: '2026-12-10', override: 'secret override note' });
    await db.update(orders).set({ status: 'Dispatched' }).where(eq(orders.id, paid));

    const v = await w.dispatch.view();
    expect(Object.keys(v).sort()).toEqual(['dispatches', 'gate', 'me', 'modules', 'notifications', 'orders']);
    expect(v.orders.map((o: any) => [o.id, o.status, o.ready])).toEqual([[paid, 'Dispatched', false], [unpaid, 'Invoiced', false]]);
    expect(Object.keys(v.orders[0]).sort()).toEqual(['id', 'party', 'ready', 'serial', 'status']);
    expect(v.dispatches).toEqual([{ id: expect.any(Number), serial: 'PR/DSP/26-27/0001', orderId: paid, courier: 'Blue Dart', awb: 'AWB123', date: '2026-12-10' }]);
    const payload = JSON.stringify(v);
    expect(payload).not.toContain(PHONE);
    expect(payload).not.toContain('secret override note');

    await db.update(orders).set({ status: 'Invoiced' }).where(eq(orders.id, paid));
    const again = await w.dispatch.view();
    expect(again.orders.find((o: any) => o.id === paid).ready).toBe(true); // 100% verified advance
  });

  it('stock on hand is visible to Admin and Production only, and set by Admin', async () => {
    const w = await world();
    await w.admin.run('stock.set', { name: 'Amber bottles', unit: 'pcs', available: '1200' });
    expect((await w.production.view()).stock.map((s: any) => [s.name, s.available, s.unit])).toEqual([['Amber bottles', 120000, 'pcs']]);
    expect((await w.admin.view()).stock).toHaveLength(1);
    for (const actor of [w.sales, w.accounts, w.designing, w.dispatch]) expect((await actor.view()).stock).toBeUndefined();
  });

  it('Admin sees item lines on confirmed orders for the department screens', async () => {
    const w = await world();
    const id = await w.confirmed(1000, 500);
    const order = (await w.admin.view()).orders.find((o: any) => o.id === id);
    expect(order.items).toEqual([expect.objectContaining({ quantity: 1, description: 'Print batch no. on label' })]);
  });
});
