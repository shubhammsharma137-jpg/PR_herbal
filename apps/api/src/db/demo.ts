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
const created = await db.insert(users).values(people.map(([name, email, role]) => ({ name, email, role, passwordHash: hash, reportFrom: '2026-01-01' })))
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
// One stale lead so the recall queue has something to show.
await db.update(leads).set({ activityAt: new Date(now - 31 * 86_400_000) }).where(sql`${leads.id} = ${ids[5]}`);
console.log('Demo workspace loaded. Sign in as admin@demo.test (or riya@demo.test, accounts@demo.test …) with password: ' + password);
await pool.end();
