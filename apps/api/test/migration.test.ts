import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import * as t from '../src/db/schema.js';
import { importLegacy, prepareLegacy } from '../src/migration/legacy.js';
import { bootstrapOwner } from '../src/auth/login.js';
import { invoiceDue } from '../src/domain/ledger.js';
import { transact } from '../src/db/client.js';
import { legacyState } from './fixtures/legacy-state.js';
import { as, count, freshDb, makeUser, signIn, T0, testApp } from './helpers.js';

const NOW = T0;

describe('serial back-fill (pure)', () => {
  it('T16: missing serials are issued once, in id order, keeping the earlier reference', () => {
    const input = legacyState();
    const s = prepareLegacy(input, NOW);
    expect(input.leads[1]).not.toHaveProperty('serial'); // input untouched
    const pick = (rows: any[]) => rows.map((r) => [r.id, r.serial, r.previousReference ?? null]);
    expect(pick(s.leads)).toEqual([[24, 'PR/LEAD/26-27/0001', null], [25, 'PR/LEAD/26-27/0002', '#25']]);
    expect(pick(s.customers)).toEqual([[20, 'PR/CUST/26-27/0001', null], [23, 'PR/CUST/26-27/0002', '#23']]);
    expect(pick(s.estimates)).toEqual([[30, 'PR/EST/26-27/0001', null], [31, 'PR/EST/26-27/0002', 'PR/26-27/31'], [32, 'PR/EST/26-27/0003', '#32']]);
    expect(pick(s.orders)).toEqual([[33, 'PR/ORD/26-27/0001', '#33'], [34, 'PR/ORD/26-27/0002', '#34']]);
    expect(pick(s.invoices)).toEqual([[35, 'INV/26-27/0001', '#35']]);
    expect(s.receipts.map((r: any) => r.serial)).toEqual(['PR/PAY/26-27/0001', 'PR/PAY/26-27/0002', 'PR/PAY/26-27/0003']);
    expect([s.callRequests[0].serial, s.leaves[0].serial, s.reports[0].serial]).toEqual(['PR/CALL/26-27/0001', 'PR/LV/26-27/0001', 'PR/RPT/26-27/0001']);
    // Running again changes nothing.
    const again = prepareLegacy(s, NOW + 86_400_000);
    expect(again.estimates.map((e: any) => e.serial)).toEqual(s.estimates.map((e: any) => e.serial));
    expect(again.documentCounters).toEqual(s.documentCounters);
  });

  it('T15: confirmed legacy jobs get a Designing number dated by confirmation and keep their order reference', () => {
    const s = prepareLegacy(legacyState(), NOW);
    expect(s.orders.map((o: any) => [o.serial, o.designSerial ?? null])).toEqual([['PR/ORD/26-27/0001', 'PR/DSG/26-27/0001'], ['PR/ORD/26-27/0002', null]]);
  });

  it('rejects malformed exports', () => {
    expect(() => prepareLegacy([], NOW)).toThrow('must be a JSON object');
    expect(() => prepareLegacy({ users: {} }, NOW)).toThrow('"users" must be an array');
    expect(() => prepareLegacy({ users: [{ id: 'x' }] }, NOW)).toThrow('positive integer id');
    expect(() => prepareLegacy({ users: [{ id: 1, role: 'Sales' }] }, NOW)).toThrow('no Admin user');
  });
});

describe('database import', () => {
  let db: Db; let close: (() => Promise<void>) | undefined;
  beforeEach(async () => { await close?.(); ({ db, close } = await freshDb()); });
  afterAll(async () => { await close?.(); });

  it('imports every collection with ids, ledger, history and working sequences', async () => {
    const summary = await importLegacy(db, legacyState(), NOW, { reportsFrom: '2026-12-10' });
    expect(summary.counts).toMatchObject({ users: 4, leads: 2, customers: 2, estimates: 3, orders: 2, invoices: 1, receipts: 3, allocations: 3, audit: 3 });
    expect(summary.warnings).toEqual(['Unknown user #9 dropped']);

    const users = await db.select().from(t.users).orderBy(asc(t.users.id));
    expect(users.map((u) => [u.id, u.email, u.role, u.active, u.passwordHash])).toEqual([
      [1, 'owner@herbal.example', 'Admin', true, null], [2, 'riya@herbal.example', 'Sales', true, null],
      [3, 'kavita@herbal.example', 'Accounts', true, null], [4, 'old@herbal.example', 'Sales', false, null],
    ]);
    expect((await db.select().from(t.leadStages).orderBy(t.leadStages.position)).map((s) => s.label)).toEqual(['New Lead', 'Connected', 'Quotation Sent', 'Order Confirmation']);
    expect(await count(db, 'customer_contacts')).toBe(2);
    expect(await count(db, 'notifications')).toBe(1); // duplicate (user, key) collapsed
    const [customer] = await db.select().from(t.customers).where(eq(t.customers.id, 20));
    expect(customer!.gstin).toBe('08ABCDE1234F1Z5');
    const [order] = await db.select().from(t.orders).where(eq(t.orders.id, 33));
    expect(order).toMatchObject({ serial: 'PR/ORD/26-27/0001', previousReference: '#33', designSerial: 'PR/DSG/26-27/0001', status: 'Invoiced', production: 'Complete' });
    const [invoice] = await db.select().from(t.invoices);
    expect(await transact(db, (tx) => invoiceDue(tx, invoice!))).toBe(520000);
    const [lead] = await db.select().from(t.leads).where(eq(t.leads.id, 25));
    expect(lead).toMatchObject({ needsProductRequirement: true, externalId: 'im:1', serial: 'PR/LEAD/26-27/0002' });
    expect(lead!.followup?.toISOString()).toBe('2026-12-01T05:30:00.000Z');
    const [audit48] = await db.select().from(t.audit).where(eq(t.audit.id, 48));
    expect(audit48!.actorId).toBeNull();

    // New work continues after legacy ids and serials.
    const admin = as(db, users[0]!);
    const { id: newLead } = await admin.run('lead.add', { customerName: 'Neha', phone: '9829000077', productRequirement: 'Tulsi', owner: 2 });
    expect(newLead).toBe(26); // each table continues after its highest legacy id
    const [created] = await db.select().from(t.leads).where(eq(t.leads.id, newLead));
    expect(created!.serial).toBe('PR/LEAD/26-27/0003');
    const { id: est } = await admin.run('estimate.save', { customer: 20, lines: [{ product: 11, quantity: '1', rate: '100', tax: '0' }] });
    expect((await db.select().from(t.estimates).where(eq(t.estimates.id, est)))[0]!.serial).toBe('PR/EST/26-27/0004');
    const { id: finalEst } = await admin.run('estimate.save', { customer: 20, finalize: true, lines: [{ product: 11, quantity: '1', rate: '100', tax: '0' }] });
    await expect(admin.run('order.open', { estimate: 31 })).rejects.toThrow(); // legacy order 34 already exists for it
    const { id: o2 } = await admin.run('order.open', { estimate: finalEst });
    expect((await db.select().from(t.orders).where(eq(t.orders.id, o2)))[0]!.serial).toBe('PR/ORD/26-27/0003');
    // Role views work over imported data.
    const v = await as(db, users[2]!).view();
    expect(v.invoices).toEqual([expect.objectContaining({ id: 35, due: 520000, lines: [expect.objectContaining({ quantity: 100 })] })]);
    expect((await as(db, users[1]!).view()).gate).toBeNull(); // cutover date applied to Sales
    expect((await db.select().from(t.users).where(eq(t.users.id, 3)))[0]!.reportFrom).toBe('2026-04-01');
  });

  it('without a cutover date, imported Sales keep their legacy report obligations', async () => {
    await importLegacy(db, legacyState(), NOW);
    const [riya] = await db.select().from(t.users).where(eq(t.users.id, 2));
    expect((await as(db, riya!).view()).gate).toBe('2026-12-09');
    await expect(importLegacy(db, legacyState(), NOW, { reportsFrom: '10/12/2026' })).rejects.toThrow('reportsFrom must be YYYY-MM-DD');
  });

  it('is all-or-nothing: a forged reversal aborts the import and writes nothing', async () => {
    const bad = legacyState();
    bad.allocations[2]!.amount = -90000;
    await expect(importLegacy(db, bad, NOW)).rejects.toThrow();
    expect(await count(db, 'users')).toBe(0);
    expect(await count(db, 'leads')).toBe(0);
  });

  it('refuses a database that already has users', async () => {
    await makeUser(db, 'Admin');
    await expect(importLegacy(db, legacyState(), NOW)).rejects.toThrow('Target database already has users');
  });

  it('T10: owner recovery sets a temporary password only for an imported Admin without credentials', async () => {
    await importLegacy(db, legacyState(), NOW);
    const password = 'temporary-owner-pass-1';
    expect(await bootstrapOwner(db, { CRM_OWNER_EMAIL: 'stranger@example.com', CRM_OWNER_PASSWORD: password }, NOW)).toBeNull();
    expect(await bootstrapOwner(db, { CRM_OWNER_EMAIL: 'riya@herbal.example', CRM_OWNER_PASSWORD: password }, NOW)).toBeNull(); // not Admin
    expect(await count(db, 'users')).toBe(4);
    const owner = await bootstrapOwner(db, { CRM_OWNER_EMAIL: 'OWNER@herbal.example', CRM_OWNER_PASSWORD: password }, NOW);
    expect(owner).toMatchObject({ id: 1, mustChangePassword: true });
    expect(await bootstrapOwner(db, { CRM_OWNER_EMAIL: 'owner@herbal.example', CRM_OWNER_PASSWORD: 'another-password-22' }, NOW)).toBeNull(); // never overwrites

    const app = await testApp(db, () => NOW);
    const client = await signIn(app, 'owner@herbal.example', password);
    const state = (await client.state()).json();
    expect(state).toMatchObject({ me: { id: 1 }, mustChangePassword: true });
    await app.close();
  });
});
