import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import { notifications, reports } from '../src/db/schema.js';
import { runJobs } from '../src/domain/jobs.js';
import { as, freshDb, makeUser, signIn, T0, testApp } from './helpers.js';

let db: Db; let close: (() => Promise<void>) | undefined;
beforeEach(async () => { await close?.(); ({ db, close } = await freshDb()); });
afterAll(async () => { await close?.(); });

/** Thursday 10 Dec 2026 at the given IST time. */
const at = (hhmm: string) => Date.parse('2026-12-10T' + hhmm + ':00+05:30');
const notes = async (userId: number) => (await db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(notifications.id)).map((n) => n.text);
const lead = { customerName: 'Asha', phone: '9829011111', productRequirement: 'Giloy juice' };

describe('daily report gate (M14, T08)', () => {
  it('blocks commands and protected views until the newest missing workday report is in', async () => {
    const user = await makeUser(db, 'Sales', 'Riya Sales', { reportFrom: '2026-12-07' }); // Mon; T0 is Thu
    const s = as(db, user);
    const gated = await s.view();
    expect(gated).toMatchObject({ gate: '2026-12-09' });
    expect(gated.leads).toBeUndefined();
    expect(gated.customers).toBeUndefined();
    await expect(s.run('lead.add', lead)).rejects.toMatchObject({ status: 423, message: 'Submit a missing daily report first' });
    await expect(s.run('leave.request', { start: '2026-12-20', end: '2026-12-21', reason: 'x' })).rejects.toMatchObject({ status: 423 });
    await expect(s.run('report.submit', { summary: 'x', date: '2026-12-08' })).rejects.toThrow('Submit the currently required report');
    await expect(s.run('report.submit', { summary: ' ' })).rejects.toThrow('Work summary is required');

    await s.run('report.submit', { summary: 'Calls with distributors', pending: 'Send samples' }); // fills 9 Dec
    expect((await s.view()).gate).toBe('2026-12-08');
    await s.run('report.submit', { summary: 'Mon-Tue backlog', date: '2026-12-08' });
    await s.run('report.submit', { summary: 'Backlog' });
    const open = await s.view();
    expect(open.gate).toBeNull();
    expect(open.leads).toEqual([]);
    await s.run('lead.add', lead);
    await expect(s.run('report.submit', { summary: 'again', date: '2026-12-07' })).rejects.toThrow('Submit the currently required report');
    const rows = await db.select().from(reports).orderBy(reports.id);
    expect(rows.map((r) => [r.serial, r.date])).toEqual([
      ['PR/RPT/26-27/0001', '2026-12-09'], ['PR/RPT/26-27/0002', '2026-12-08'], ['PR/RPT/26-27/0003', '2026-12-07'],
    ]);
  });

  it('counts the day’s activity, skips Sundays, and approved leave is exempt', async () => {
    const adminUser = await makeUser(db, 'Admin');
    const user = await makeUser(db, 'Sales', 'Riya Sales', { reportFrom: '2026-12-10' });
    const s = as(db, user), admin = as(db, adminUser);
    const { id } = await s.run('lead.add', lead);
    await s.run('lead.activity', { id, kind: 'Call', remark: 'Discussed MOQ' });
    await s.run('lead.activity', { id, kind: 'Call', remark: 'Shared catalogue' });
    await s.run('report.submit', { summary: 'Two calls' });
    expect((await db.select().from(reports))[0]!.counts).toEqual({ 'lead.activity': 2, 'estimate.save': 0, 'order.open': 0, 'order.confirm': 0, 'payment.record': 0 });
    await expect(s.run('report.submit', { summary: 'dup' })).rejects.toThrow('Report already submitted or leave exempt');

    // Fri 11 missing, Sat 12 on approved leave, Sun 13 not a workday → on Mon 14 the gate is Fri 11.
    const monday = Date.parse('2026-12-14T10:00:00+05:30');
    await admin.run('leave.mark', { user: user.id, start: '2026-12-12', end: '2026-12-12', reason: 'Family function' });
    expect((await s.view(monday)).gate).toBe('2026-12-11');
    await s.run('report.submit', { summary: 'Friday' }, monday);
    expect((await s.view(monday)).gate).toBeNull();
    await expect(s.run('report.submit', { summary: 'Sat', date: '2026-12-12' }, monday)).rejects.toThrow('Submit the currently required report');
  });

  it('answers 423 over HTTP and other roles are never gated', async () => {
    const app = await testApp(db, () => T0);
    const sales = await makeUser(db, 'Sales', 'Riya Sales', { reportFrom: '2026-12-01' });
    await makeUser(db, 'Accounts', 'Kavita Accounts', { reportFrom: '2026-01-01' });
    const client = await signIn(app, sales.email);
    const res = await client.command('lead.add', lead);
    expect(res.statusCode).toBe(423);
    expect(res.json()).toMatchObject({ error: 'Submit a missing daily report first' });
    expect((await client.state()).json().gate).toBe('2026-12-09');
    const accounts = await signIn(app, 'kavita.accounts@example.com');
    expect((await accounts.state()).json().gate).toBeNull();
    await app.close();
  });
});

describe('leave (M15)', () => {
  it('Sales request, Admin approves or rejects once; Admin marks approved leave for Sales only', async () => {
    const adminUser = await makeUser(db, 'Admin');
    const user = await makeUser(db, 'Sales', 'Riya Sales');
    const accounts = await makeUser(db, 'Accounts');
    const s = as(db, user), admin = as(db, adminUser);
    await expect(s.run('leave.request', { start: '2026-12-21', end: '2026-12-20', reason: 'x' })).rejects.toThrow('Enter a valid leave period');
    await expect(s.run('leave.request', { start: '2026-02-30', end: '2026-03-01', reason: 'x' })).rejects.toThrow('Enter a valid leave period');
    await expect(s.run('leave.request', { start: '2026-12-21', end: '2026-12-22', reason: '' })).rejects.toThrow('Reason is required');
    const { id } = await s.run('leave.request', { start: '2026-12-21', end: '2026-12-22', reason: 'Wedding' });
    expect(await notes(adminUser.id)).toEqual(['Leave request · Riya Sales · 2026-12-21 to 2026-12-22']);
    await expect(s.run('leave.review', { id, approve: true })).rejects.toThrow('Access denied');
    await expect(s.run('leave.mark', { user: user.id, start: '2026-12-21', end: '2026-12-21', reason: 'x' })).rejects.toThrow('Access denied');
    await admin.run('leave.review', { id, approve: true });
    await expect(admin.run('leave.review', { id, approve: false })).rejects.toThrow('Leave is already decided');
    expect(await notes(user.id)).toEqual(['Leave approved · 2026-12-21 to 2026-12-22']);
    await expect(admin.run('leave.mark', { user: accounts.id, start: '2026-12-21', end: '2026-12-21', reason: 'x' })).rejects.toThrow('Leave is for Sales users');
    await expect(as(db, accounts).run('leave.request', { start: '2026-12-21', end: '2026-12-21', reason: 'x' })).rejects.toThrow('Access denied');

    const other = await makeUser(db, 'Sales', 'Arjun Sales');
    await as(db, other).run('leave.request', { start: '2026-12-24', end: '2026-12-24', reason: 'Personal' });
    expect((await s.view()).leaves.map((l: any) => l.reason)).toEqual(['Wedding']);
    expect((await admin.view()).leaves.map((l: any) => l.reason)).toEqual(['Personal', 'Wedding']);
  });
});

describe('IST schedule (M16, doc 15)', () => {
  it('17:30 report due, 18:00 missing/overdue to Admin, 19:00 performance, each once', async () => {
    const adminUser = await makeUser(db, 'Admin');
    const riya = await makeUser(db, 'Sales', 'Riya Sales');
    const arjun = await makeUser(db, 'Sales', 'Arjun Sales');
    const away = await makeUser(db, 'Sales', 'Away Sales');
    await as(db, adminUser).run('leave.mark', { user: away.id, start: '2026-12-10', end: '2026-12-10', reason: 'Leave' });
    const { id } = await as(db, riya).run('lead.add', lead);
    await as(db, riya).run('lead.activity', { id, kind: 'Schedule follow-up', followup: '2026-12-10T09:00+05:30' });
    await as(db, arjun).run('report.submit', { summary: 'Done' });

    await runJobs(db, at('17:29'));
    expect(await notes(riya.id)).toEqual([]);
    await runJobs(db, at('17:30'));
    await runJobs(db, at('17:45'));
    expect(await notes(riya.id)).toEqual(['Daily report is due']);
    expect(await notes(arjun.id)).toEqual([]);
    expect(await notes(away.id)).toEqual([]);
    expect(await notes(adminUser.id)).toEqual([]);
    await runJobs(db, at('18:00'));
    await runJobs(db, at('19:05'));
    await runJobs(db, at('19:30'));
    expect(await notes(adminUser.id)).toEqual(['Missing reports · Riya Sales', 'Overdue follow-ups · 1', 'Sales performance · 1/2 reports received']);
  });

  it('Sunday sends only the overdue follow-up summary', async () => {
    const adminUser = await makeUser(db, 'Admin');
    const riya = await makeUser(db, 'Sales', 'Riya Sales', { reportFrom: null });
    await runJobs(db, Date.parse('2026-12-13T19:30:00+05:30'));
    expect(await notes(riya.id)).toEqual([]);
    expect(await notes(adminUser.id)).toEqual(['Overdue follow-ups · 0']);
  });
});
