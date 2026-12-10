/**
 * Loads a small, entirely fictional demo workspace for previews and screenshots.
 * Refuses to run when NODE_ENV=production or when the database already has leads.
 *   pnpm --filter @crm/api seed:demo
 */
import { sql } from 'drizzle-orm';
import { createDb, createPool, transact } from './client.js';
import { runMigrations } from './migrate.js';
import { seedReferenceData } from './seed.js';
import { leads, users } from './schema.js';
import { istDate } from '../domain/time.js';
import { hashPassword } from '../auth/passwords.js';
import { runCommand } from '../domain/commands.js';
import { toActor } from '../domain/context.js';

if (process.env.NODE_ENV === 'production') throw new Error('Refusing to load demo data in production');
const url = process.env.DATABASE_URL!;
await runMigrations(url);
const pool = createPool(url);
const db = createDb(pool);
await seedReferenceData(db);
const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(leads) as [{ n: number }];
if (n > 0) { console.log('Demo skipped: database already has leads'); process.exit(0); }

const password = process.env.DEMO_PASSWORD ?? 'demo-password-123';
const hash = await hashPassword(password);
const people = [
  ['Demo Admin', 'admin@demo.test', 'Admin'], ['Riya Sharma', 'riya@demo.test', 'Sales'], ['Arjun Mehta', 'arjun@demo.test', 'Sales'],
  ['Kavita Jain', 'accounts@demo.test', 'Accounts'], ['Design Desk', 'design@demo.test', 'Designing'],
  ['Production Floor', 'production@demo.test', 'Production'], ['Dispatch Desk', 'dispatch@demo.test', 'Dispatch'],
] as const;
const created = await db.insert(users).values(people.map(([name, email, role]) => ({ name, email, role, passwordHash: hash, reportFrom: istDate(Date.now()) })))
  .onConflictDoNothing().returning();
const admin = toActor(created.find((u) => u.role === 'Admin')!);
const now = Date.now();
const run = (action: string, data: Record<string, unknown>, at = now) => transact(db, (tx) => runCommand({ tx, actor: admin, now: at }, action, data)) as Promise<any>;

const samples = [
  ['Asha Verma', 'Verma Ayurveda', '9829000001', 'Ashwagandha capsules 500 mg, 60 count, 1000 bottles'],
  ['Rahul Gupta', '', '9829000002', 'Giloy juice 500 mL private label'],
  ['', 'Shree Naturals', '9829000003', 'Triphala powder 200 g pouches'],
  ['Neha Singh', 'Wellness Mart', '9829000004', 'Tulsi drops 30 mL, 2000 units'],
  ['Vikram Rao', '', '9829000005', 'Amla juice 1 L'],
  ['Pooja Patel', 'Patel Herbals', '9829000006', 'Moringa tablets 60 count'],
];
const ids: number[] = [];
for (const [customerName, companyName, phone, productRequirement] of samples) {
  ids.push((await run('lead.add', { customerName, companyName, phone, productRequirement })).id);
}
const stages = ['Connected', 'Details Shared', 'Quotation Sent', 'Negotiation & Doubts'];
for (const [i, id] of ids.slice(0, 4).entries()) {
  await run('lead.activity', { id, kind: 'Communication', remark: 'Discussed requirement and MOQ', stage: stages[i],
    followup: new Date(now + (i - 1) * 86_400_000).toISOString() });
}
// Masters, a customer and two estimates
const salesId = created.find((u) => u.email === 'riya@demo.test')!.id;
const { id: bottle } = await run('packaging.add', { name: '60cc HDPE bottle', kind: 'Bottle' });
const { id: amber } = await run('packaging.add', { name: '500 mL amber PET', kind: 'Bottle' });
const { id: carton } = await run('packaging.add', { name: 'Printed mono carton', kind: 'Box' });
const { id: ashwa } = await run('product.add', { category: 'Capsule', name: 'Ashwagandha', strengthMg: '500', packingSize: '60', bottle, boxType: 'Paper Box', box: carton });
const { id: giloy } = await run('product.add', { category: 'Juice', name: 'Giloy', packingSize: '500', bottle: amber, boxType: 'No box' });
await run('price.set', { product: ashwa, bottle, box: carton, from: '1', floor: '95', suggested: '110' });
await run('price.set', { product: ashwa, bottle, box: carton, from: '1000', floor: '88' });
await run('price.set', { product: giloy, bottle: amber, from: '1', floor: '70', suggested: '85' });
const { id: customer } = await run('customer.add', { name: 'Verma Ayurveda', phone: '9829000001', salesperson: salesId, billing: '14 MI Road, Jaipur 302001', gstin: '08ABCDE1234F1Z5' });
const { id: finalEstimate } = await run('estimate.save', { customer, finalize: true, placeOfSupply: '08-Rajasthan', lines: [
  { product: ashwa, quantity: '1000', rate: '105', discount: '5000', tax: '12', hsn: '30049011', unit: 'Pcs', description: 'Private label, 2-colour print' }] });
await run('estimate.save', { customer, placeOfSupply: '08-Rajasthan', lines: [
  { product: giloy, quantity: '300', rate: '82', discount: '0', tax: '12', hsn: '21069099', unit: 'Btl' }] });

// An order with a verified 50% advance and one pending receipt awaiting Accounts
const actorOf = (email: string) => toActor(created.find((u) => u.email === email)!);
const runAs = (email: string, action: string, data: Record<string, unknown>) => transact(db, (tx) => runCommand({ tx, actor: actorOf(email), now }, action, data)) as Promise<any>;
const { id: order } = await runAs('riya@demo.test', 'order.open', { estimate: finalEstimate });
const { id: advance } = await runAs('riya@demo.test', 'payment.record', { order, amount: '60000', mode: 'NEFT', reference: 'UTR2026121000123', date: new Date(now + 19800000).toISOString().slice(0, 10) });
await runAs('accounts@demo.test', 'payment.review', { id: advance, approve: true });
await runAs('riya@demo.test', 'order.confirm', { id: order });
// Departments: production approved and started, artwork done; stock on hand for the floor.
await runAs('riya@demo.test', 'production.approve', { id: order });
await runAs('production@demo.test', 'production.update', { id: order, stage: 'In Progress' });
await runAs('design@demo.test', 'design.update', { id: order, stage: 'Design Complete', remark: 'Artwork approved by client' });
for (const [name, unit, available] of [['60cc HDPE bottles', 'pcs', '4200'], ['Printed mono cartons', 'pcs', '1800'], ['Ashwagandha extract', 'kg', '36.5']]) {
  await run('stock.set', { name, unit, available });
}
await runAs('riya@demo.test', 'payment.record', { customer, amount: '15000', mode: 'UPI', reference: 'UPI-778812', remark: 'Part payment for next lot' });

// A fully paid order taken through production, invoice and dispatch, plus a standalone invoice.
const arjunId = created.find((u) => u.email === 'arjun@demo.test')!.id;
const { id: shree } = await run('customer.add', { name: 'Shree Naturals', phone: '9829000003', salesperson: arjunId, billing: 'Plot 22, Sitapura, Jaipur 302022', gstin: '08AAACS1234K1Z2' });
const { id: shreeEstimate } = await runAs('arjun@demo.test', 'estimate.save', { customer: shree, finalize: true, placeOfSupply: '08-Rajasthan', lines: [
  { product: giloy, quantity: '300', rate: '84', discount: '0', tax: '12', hsn: '21069099', unit: 'Btl', description: 'Shree Naturals label' }] });
const { id: shreeOrder } = await runAs('arjun@demo.test', 'order.open', { estimate: shreeEstimate });
const { id: shreePaid } = await runAs('arjun@demo.test', 'payment.record', { order: shreeOrder, amount: '28224', mode: 'NEFT', reference: 'UTR2026120900456' });
await runAs('accounts@demo.test', 'payment.review', { id: shreePaid, approve: true });
await runAs('arjun@demo.test', 'order.confirm', { id: shreeOrder });
await runAs('arjun@demo.test', 'production.approve', { id: shreeOrder });
await runAs('production@demo.test', 'production.update', { id: shreeOrder, stage: 'In Progress' });
await runAs('production@demo.test', 'production.update', { id: shreeOrder, stage: 'Complete' });
await runAs('accounts@demo.test', 'invoice.issue', { id: shreeOrder });
const { id: shreeDispatch } = await runAs('accounts@demo.test', 'dispatch.record', { id: shreeOrder, courier: 'Blue Dart', awb: 'BD7781203344' });
await runAs('arjun@demo.test', 'dispatch.remark', { id: shreeDispatch, remark: 'Customer asked for delivery before noon' });
await runAs('accounts@demo.test', 'invoice.direct', { customer: shree, placeOfSupply: '08-Rajasthan', lines: [
  { product: giloy, quantity: '50', rate: '85', tax: '12', hsn: '21069099', unit: 'Btl' }] });

// People ops: a submitted daily report and a pending leave request for Admin to review.
await runAs('riya@demo.test', 'report.submit', { summary: 'Confirmed Verma Ayurveda order; production started', pending: 'Follow up on pending UPI receipt' });
const nextWeek = istDate(Date.now() + 7 * 86_400_000);
await runAs('arjun@demo.test', 'leave.request', { start: nextWeek, end: nextWeek, reason: 'Family function' });

// One stale lead so the recall queue has something to show.
await db.update(leads).set({ activityAt: new Date(now - 31 * 86_400_000) }).where(sql`${leads.id} = ${ids[5]}`);
console.log('Demo workspace loaded. Sign in as admin@demo.test (or riya@demo.test, accounts@demo.test …) with password: ' + password);
await pool.end();
