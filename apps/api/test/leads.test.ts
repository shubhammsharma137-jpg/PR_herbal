import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import { transact } from '../src/db/client.js';
import { customers, leads, leaves, notifications } from '../src/db/schema.js';
import { runJobs } from '../src/domain/jobs.js';
import { DAY_MS } from '../src/domain/time.js';
import { ORIGIN, T0, as, freshDb, makeUser, signIn, testApp } from './helpers.js';

let db: Db; let close: (() => Promise<void>) | undefined;
beforeEach(async () => { await close?.(); ({ db, close } = await freshDb()); });
afterAll(async () => { await close?.(); });

const lead = (over: Record<string, unknown> = {}) => ({ customerName: 'Asha Mehta', phone: '9829012345', productRequirement: 'Ashwagandha capsules', ...over });
const getLead = async (id: number) => (await db.select().from(leads).where(eq(leads.id, id)))[0]!;

describe('lead intake (M02)', () => {
  it('T21: Sales can add their own leads and must supply a product requirement', async () => {
    const s = as(db, await makeUser(db, 'Sales', 'Sales One'));
    await expect(s.run('lead.add', lead({ productRequirement: '' }))).rejects.toThrow('Product requirement is required');
    const { id } = await s.run('lead.add', lead());
    const row = await getLead(id);
    expect(row.ownerId).toBeTypeOf('number');
    expect(row.stage).toBe('New Lead');
    expect(row.serial).toBe('PR/LEAD/26-27/0001');
    expect(row.source).toBe('Manual');
  });

  it('T23: customer and company names are independent; one of them is required', async () => {
    const a = as(db, await makeUser(db, 'Admin'));
    await makeUser(db, 'Sales');
    const { id } = await a.run('lead.add', lead({ customerName: '', companyName: 'Herbal Traders' }));
    const row = await getLead(id);
    expect(row.customerName).toBe('');
    expect(row.companyName).toBe('Herbal Traders');
    expect(row.name).toBe('Herbal Traders');
    await expect(a.run('lead.add', lead({ customerName: '', companyName: '' }))).rejects.toThrow('Customer or company name is required');
  });

  it('validates phone and email', async () => {
    const a = as(db, await makeUser(db, 'Admin'));
    await expect(a.run('lead.add', lead({ phone: '123' }))).rejects.toThrow('Enter a valid phone number');
    await expect(a.run('lead.add', lead({ email: 'not-an-email' }))).rejects.toThrow('Enter a valid email address');
  });

  it('round-robins new enquiries across active Sales and leaves them unassigned when none are eligible', async () => {
    const admin = as(db, await makeUser(db, 'Admin'));
    const { id: none } = await admin.run('lead.add', lead({ phone: '9000000001' }));
    expect((await getLead(none)).ownerId).toBeNull();
    const s1 = await makeUser(db, 'Sales', 'RR One');
    const s2 = await makeUser(db, 'Sales', 'RR Two');
    const owners = [];
    for (let i = 2; i <= 5; i++) owners.push((await getLead((await admin.run('lead.add', lead({ phone: '900000000' + i }))).id)).ownerId);
    expect(owners).toEqual([s1.id, s2.id, s1.id, s2.id]);
  });

  it('T07: approved leave skips round robin but repeat enquiries keep their original owner', async () => {
    const admin = as(db, await makeUser(db, 'Admin'));
    const s1 = await makeUser(db, 'Sales', 'Leave One');
    const s2 = await makeUser(db, 'Sales', 'Leave Two');
    const { id: first } = await admin.run('lead.add', lead({ phone: '9111111111' }));
    expect((await getLead(first)).ownerId).toBe(s1.id);
    await db.insert(leaves).values({ serial: 'PR/LV/26-27/0001', userId: s1.id, start: '2026-12-09', end: '2026-12-11', status: 'Approved', reason: 'Family' });
    const { id: repeat } = await admin.run('lead.add', lead({ phone: '+91 91111 11111' }));
    expect((await getLead(repeat)).ownerId).toBe(s1.id);
    const { id: fresh1 } = await admin.run('lead.add', lead({ phone: '9222222222' }));
    const { id: fresh2 } = await admin.run('lead.add', lead({ phone: '9333333333' }));
    expect([(await getLead(fresh1)).ownerId, (await getLead(fresh2)).ownerId]).toEqual([s2.id, s2.id]);
  });

  it('T20: manual and CSV enquiries keep the current salesperson while exact retries stay idempotent', async () => {
    const admin = as(db, await makeUser(db, 'Admin'));
    const s1 = await makeUser(db, 'Sales', 'Keep One');
    const s2 = await makeUser(db, 'Sales', 'Keep Two');
    await db.insert(customers).values({ serial: 'PR/CUST/26-27/0001', name: 'Existing Co', phone: '9444444444', ownerId: s2.id });
    const rows = [lead({ phone: '9444444444', externalId: 'A1' }), lead({ phone: '9555555555', externalId: 'A2' })];
    const first = await admin.run('lead.import', { rows });
    expect(first.results.map((r: any) => r.duplicate ?? false)).toEqual([false, false]);
    expect((await getLead(first.results[0].id)).ownerId).toBe(s2.id); // account owner wins
    expect((await getLead(first.results[1].id)).ownerId).toBe(s1.id);
    expect((await getLead(first.results[0].id)).externalId).toBe('csv:A1');
    const retry = await admin.run('lead.import', { rows });
    expect(retry.results.map((r: any) => r.duplicate)).toEqual([true, true]);
    const n = await db.select({ n: sql<number>`count(*)::int` }).from(leads);
    expect(n[0]!.n).toBe(2);
  });

  it('CSV import reports bad rows without losing good ones, and is Admin-only', async () => {
    const admin = as(db, await makeUser(db, 'Admin'));
    const sales = as(db, await makeUser(db, 'Sales'));
    const res = await admin.run('lead.import', { rows: [lead({ phone: 'x' }), lead({ phone: '9666666666' })] });
    expect(res.results[0].error).toBe('Enter a valid phone number');
    expect(res.results[1].id).toBeTypeOf('number');
    await expect(sales.run('lead.import', { rows: [lead()] })).rejects.toThrow('Access denied');
    await expect(admin.run('lead.import', { rows: [] })).rejects.toThrow('Supply 1–500 mapped rows');
  });
});

describe('scope and activity (M02, M04)', () => {
  it('Sales cannot see or act on another salesperson\'s lead', async () => {
    const s1 = await makeUser(db, 'Sales', 'Scope One');
    const s2 = await makeUser(db, 'Sales', 'Scope Two');
    const { id } = await as(db, s1).run('lead.add', lead());
    expect((await as(db, s2).view()).leads).toHaveLength(0);
    await expect(as(db, s2).run('lead.activity', { id, kind: 'Call', remark: 'hi' })).rejects.toThrow('Record unavailable');
  });

  it('qualifying activity needs a remark and renews the clock; scheduling and stage changes do not', async () => {
    const s = as(db, await makeUser(db, 'Sales', 'Sales user', { reportFrom: null })); // not report-gated across days
    const { id } = await s.run('lead.add', lead());
    await expect(s.run('lead.activity', { id, kind: 'Call' })).rejects.toThrow('Remark is required');
    await s.run('lead.activity', { id, kind: 'Schedule follow-up', followup: '2026-12-12T11:00+05:30', stage: 'Connected' }, T0 + DAY_MS);
    let row = await getLead(id);
    expect(row.activityAt.getTime()).toBe(T0);
    expect(row.stage).toBe('Connected');
    expect(row.followup?.toISOString()).toBe('2026-12-12T05:30:00.000Z');
    await s.run('lead.activity', { id, kind: 'Completed follow-up', remark: 'Spoke, sending details' }, T0 + 2 * DAY_MS);
    row = await getLead(id);
    expect(row.activityAt.getTime()).toBe(T0 + 2 * DAY_MS);
    expect(row.followup).toBeNull();
    await expect(s.run('lead.activity', { id, kind: 'Stage', stage: 'Nope' })).rejects.toThrow('Select a valid stage');
    await expect(s.run('lead.activity', { id, kind: 'Dance' })).rejects.toThrow('Invalid activity');
  });

  it('call requests are completed by logging a call against them', async () => {
    const user = await makeUser(db, 'Sales');
    const s = as(db, user);
    const { id } = await s.run('lead.add', lead());
    const { id: request } = await s.run('call.request', { id });
    expect((await s.view()).callRequests).toHaveLength(1);
    await s.run('lead.activity', { id, kind: 'Call', remark: 'Called back', request });
    expect((await s.view()).callRequests).toHaveLength(0);
    await expect(s.run('lead.activity', { id, kind: 'Call', remark: 'again', request })).rejects.toThrow('Call request unavailable');
  });

  it('stage changes are blocked until a missing product requirement is added', async () => {
    const admin = as(db, await makeUser(db, 'Admin'));
    await makeUser(db, 'Sales');
    const id = await transact(db, async (tx) => (await import('../src/domain/leads.js')).importIndiaMartLead(tx,
      { CODE: 200, RESPONSE: { UNIQUE_QUERY_ID: '77', SENDER_MOBILE: '9777777777', SENDER_NAME: 'Buyer' } }, T0)).then((r) => r.id);
    expect((await getLead(id)).needsProductRequirement).toBe(true);
    await expect(admin.run('lead.activity', { id, kind: 'Stage', stage: 'Connected' })).rejects.toThrow('Add the product requirement before changing the stage');
    await admin.run('lead.productRequirement', { id, productRequirement: 'Giloy juice' });
    await admin.run('lead.activity', { id, kind: 'Stage', stage: 'Connected' });
    expect((await getLead(id)).stage).toBe('Connected');
  });

  it('Admin can rename stages and must choose a fallback for leads in removed stages', async () => {
    const admin = as(db, await makeUser(db, 'Admin'));
    await makeUser(db, 'Sales');
    const { id } = await admin.run('lead.add', lead());
    await expect(admin.run('stage.save', { labels: ['Fresh', 'Won'] })).rejects.toThrow('Choose a fallback for leads in removed stages');
    await expect(admin.run('stage.save', { labels: ['A', 'A'] })).rejects.toThrow('Duplicate stage');
    await admin.run('stage.save', { labels: ['Fresh', 'Won'], moveTo: 'Fresh' });
    expect((await getLead(id)).stage).toBe('Fresh');
    expect((await admin.view()).stages).toEqual(['Fresh', 'Won']);
  });
});

describe('inactivity and recall (M03, BR-03)', () => {
  it('T06: warns once at 25 days, recalls at 30, and opening a lead does not renew', async () => {
    const admin = as(db, await makeUser(db, 'Admin'));
    const sales = await makeUser(db, 'Sales');
    const { id } = await as(db, sales).run('lead.add', lead());
    await runJobs(db, T0 + 24 * DAY_MS);
    expect(await db.select().from(notifications)).toHaveLength(0);
    await as(db, sales).view(T0 + 26 * DAY_MS); // opening/viewing is not activity
    await runJobs(db, T0 + 25 * DAY_MS);
    await runJobs(db, T0 + 26 * DAY_MS);
    const warnings = await db.select().from(notifications).where(eq(notifications.userId, sales.id));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.text).toBe('Lead inactivity warning · Asha Mehta');
    await runJobs(db, T0 + 30 * DAY_MS);
    const row = await getLead(id);
    expect(row.recalled).toBe(true);
    expect(row.recallReason).toBe('30 days without qualifying activity');
    expect((await as(db, sales).view()).leads).toHaveLength(0);
    expect((await admin.view()).recalled).toHaveLength(1);
    await expect(as(db, sales).run('lead.activity', { id, kind: 'Call', remark: 'x' })).rejects.toThrow('Record unavailable');
    // Admin reassigns: restores eligibility and restarts the clock
    await admin.run('lead.assign', { id, owner: sales.id }, T0 + 31 * DAY_MS);
    const back = await getLead(id);
    expect(back.recalled).toBe(false);
    expect(back.activityAt.getTime()).toBe(T0 + 31 * DAY_MS);
  });

  it('lead.assign is Admin-only and needs an active Sales user', async () => {
    const admin = as(db, await makeUser(db, 'Admin'));
    const sales = await makeUser(db, 'Sales');
    const acc = await makeUser(db, 'Accounts');
    const { id } = await admin.run('lead.add', lead());
    await expect(as(db, sales).run('lead.assign', { id, owner: sales.id })).rejects.toThrow('Access denied');
    await expect(admin.run('lead.assign', { id, owner: acc.id })).rejects.toThrow('Select an active Sales user');
  });
});

describe('IndiaMART push (T12)', () => {
  const TOKEN = 'a'.repeat(64);
  const payload = (id: string, mobile = '9888888888') => ({ CODE: 200, STATUS: 'SUCCESS', RESPONSE: {
    UNIQUE_QUERY_ID: id, QUERY_TYPE: 'W', QUERY_TIME: '2026-12-10 10:00:00', SENDER_NAME: 'Ravi', SENDER_MOBILE: '+91-' + mobile,
    SENDER_EMAIL: 'ravi' + id + '@example.com', SENDER_COMPANY: 'Ravi Pharma', SENDER_CITY: 'Jaipur', SENDER_STATE: 'Rajasthan',
    SUBJECT: 'Requirement for Tulsi drops', QUERY_PRODUCT_NAME: 'Tulsi Drops', QUERY_MESSAGE: 'Need 500 units' } });

  it('authenticates, deduplicates retries and assigns distinct enquiries', async () => {
    await makeUser(db, 'Sales', 'IM One');
    await makeUser(db, 'Sales', 'IM Two');
    const app = await (await import('../src/http/app.js')).buildApp({ db, origin: ORIGIN, sessionSecret: 'x'.repeat(40), indiaMartToken: TOKEN });
    const post = (token: string, body: unknown) => app.inject({ method: 'POST', url: '/api/integrations/indiamart/' + token, payload: body as object });
    expect((await post('b'.repeat(64), payload('1'))).statusCode).toBe(404);
    expect((await post('short', payload('1'))).statusCode).toBe(404);
    const first = await post(TOKEN, payload('1001'));
    expect(first.json()).toEqual({ status: 'success', duplicate: false });
    expect((await post(TOKEN, payload('1001'))).json()).toEqual({ status: 'success', duplicate: true });
    await post(TOKEN, payload('1002', '9123456780'));
    const rows = await db.select().from(leads).orderBy(leads.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.externalId).toBe('indiamart:1001');
    expect(rows[0]!.phone).toBe('9888888888');
    expect(rows[0]!.productRequirement).toBe('Tulsi Drops');
    expect((rows[0]!.enquiry as any).city).toBe('Jaipur');
    expect(new Set(rows.map((r) => r.ownerId)).size).toBe(2);
    expect((await post(TOKEN, { CODE: 500 })).statusCode).toBe(400);
    await app.close();
  });

  it('webhook setup is Admin-only', async () => {
    const admin = await makeUser(db, 'Admin');
    const sales = await makeUser(db, 'Sales');
    const app = await testApp(db);
    expect((await app.inject({ method: 'GET', url: '/api/integrations/indiamart', headers: { cookie: (await signIn(app, sales.email)).headers.cookie } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/integrations/indiamart', headers: { cookie: (await signIn(app, admin.email)).headers.cookie } })).json().webhook).toBeNull();
    await app.close();
  });
});
