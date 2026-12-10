import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import { transact } from '../src/db/client.js';
import { nextSerial } from '../src/domain/serials.js';
import { ORIGIN, PASSWORD, count, freshDb, makeUser, signIn, testApp } from './helpers.js';

let db: Db; let close: () => Promise<void>;
let app: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { ({ db, close } = await freshDb()); app = await testApp(db); });
afterAll(async () => { await app.close(); await close(); });

describe('schema invariants', () => {
  it('seeds the default lead stages', async () => {
    expect(await count(db, 'lead_stages')).toBe(9);
  });
  it('keeps the audit log append-only', async () => {
    await db.execute(sql`insert into audit (event) values ('test.event')`);
    await expect(db.execute(sql`update audit set event = 'x'`)).rejects.toThrow();
    await expect(db.execute(sql`delete from audit`)).rejects.toThrow();
  });
  it('increments document counters independently per type and FY (T14)', async () => {
    const t = Date.parse('2026-12-10T10:00:00Z');
    const got = await transact(db, async (tx) => [
      await nextSerial(tx, 'EST', t), await nextSerial(tx, 'EST', t), await nextSerial(tx, 'INV', t),
      await nextSerial(tx, 'EST', Date.parse('2027-04-02T00:00:00Z')),
    ]);
    expect(got).toEqual(['PR/EST/26-27/0001', 'PR/EST/26-27/0002', 'INV/26-27/0001', 'PR/EST/27-28/0001']);
  });
  it('never issues duplicate serials under concurrency', async () => {
    const t = Date.parse('2026-12-10T10:00:00Z');
    const serials = await Promise.all(Array.from({ length: 20 }, () => transact(db, (tx) => nextSerial(tx, 'ORD', t))));
    expect(new Set(serials).size).toBe(20);
  });
});

describe('authentication and sessions', () => {
  it('signs in, exposes role-scoped state and signs out', async () => {
    const admin = await makeUser(db, 'Admin', 'Owner Admin');
    const client = await signIn(app, admin.email);
    const state = await client.state();
    expect(state.statusCode).toBe(200);
    const body = state.json();
    expect(body.me.role).toBe('Admin');
    expect(body.modules).toContain('Security');
    expect(body.users.length).toBeGreaterThan(0);
    expect(state.headers['cache-control']).toBe('no-store');
    expect(state.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: client.headers });
    expect(out.statusCode).toBe(200);
    expect((await client.state()).statusCode).toBe(401);
  });

  it('gives the same error for unknown email and wrong password, and locks after 5 failures', async () => {
    const user = await makeUser(db, 'Sales', 'Lockout Sales');
    const attempt = (email: string, password: string) => app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email, password } });
    const unknown = await attempt('nobody@example.com', 'whatever-password');
    const wrong = await attempt(user.email, 'wrong-password-1');
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
    for (let i = 0; i < 4; i++) await attempt(user.email, 'wrong-password-1');
    const locked = await attempt(user.email, PASSWORD);
    expect(locked.statusCode).toBe(429);
  });

  it('rejects mutations without matching origin or CSRF token', async () => {
    const admin = await makeUser(db, 'Admin', 'Csrf Admin');
    const client = await signIn(app, admin.email);
    const payload = { action: 'user.create', data: { name: 'X', email: 'x@example.com', role: 'Sales' } };
    const badOrigin = await app.inject({ method: 'POST', url: '/api/command', headers: { ...client.headers, origin: 'https://evil.test' }, payload });
    const noToken = await app.inject({ method: 'POST', url: '/api/command', headers: { origin: ORIGIN, cookie: client.headers.cookie }, payload });
    expect(badOrigin.statusCode).toBe(403);
    expect(noToken.statusCode).toBe(403);
  });

  it('refuses disabled accounts and ends their sessions immediately', async () => {
    const admin = await makeUser(db, 'Admin', 'Toggle Admin');
    const sales = await makeUser(db, 'Sales', 'Toggle Sales');
    const a = await signIn(app, admin.email);
    const s = await signIn(app, sales.email);
    expect((await a.command('user.toggle', { id: sales.id })).statusCode).toBe(200);
    expect((await s.state()).statusCode).toBe(401);
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email: sales.email, password: PASSWORD } });
    expect(login.statusCode).toBe(403);
  });
});

describe('user administration (M17)', () => {
  it('only Admin can create users; duplicates and bad roles are rejected', async () => {
    const admin = await makeUser(db, 'Admin', 'Users Admin');
    const accounts = await makeUser(db, 'Accounts', 'Users Accounts');
    const a = await signIn(app, admin.email);
    const acc = await signIn(app, accounts.email);
    expect((await acc.command('user.create', { name: 'N', email: 'n@example.com', role: 'Sales' })).statusCode).toBe(403);
    const ok = await a.command('user.create', { name: 'New Sales', email: 'New.Sales@Example.com', role: 'Sales' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().email).toBe('new.sales@example.com');
    expect((await a.command('user.create', { name: 'Dup', email: 'new.sales@example.com', role: 'Sales' })).json().error).toBe('User already exists');
    expect((await a.command('user.create', { name: 'R', email: 'r@example.com', role: 'Root' })).json().error).toBe('Choose a role');
  });

  it('Admin cannot disable their own account', async () => {
    const admin = await makeUser(db, 'Admin', 'Self Admin');
    const a = await signIn(app, admin.email);
    const res = await a.command('user.toggle', { id: admin.id });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('You cannot disable your current account');
  });

  it('a temporary password forces a change before any command', async () => {
    const admin = await makeUser(db, 'Admin', 'Reset Admin');
    const target = await makeUser(db, 'Accounts', 'Reset Target');
    const a = await signIn(app, admin.email);
    expect((await a.command('user.resetPassword', { id: target.id, password: 'temporary-pass-123' })).statusCode).toBe(200);
    const t = await signIn(app, target.email, 'temporary-pass-123');
    expect((await t.state()).json().mustChangePassword).toBe(true);
    expect((await t.command('user.toggle', { id: admin.id })).statusCode).toBe(403);
    const changed = await app.inject({ method: 'POST', url: '/api/auth/password', headers: t.headers, payload: { current: 'temporary-pass-123', next: 'a-brand-new-password' } });
    expect(changed.statusCode).toBe(200);
  });

  it('Designing sees no user list or audit (role projection)', async () => {
    const d = await makeUser(db, 'Designing', 'Proj Designer');
    const body = (await (await signIn(app, d.email)).state()).json();
    expect(body.users).toBeUndefined();
    expect(body.audit).toBeUndefined();
    expect(body.stages).toBeUndefined();
    expect(body.modules).toEqual(['Overview', 'Designing', 'Notifications']);
  });
});

describe('rate limiting', () => {
  it('throttles repeated sign-in attempts from one address', async () => {
    const limited = await testApp(db, undefined, 3);
    const attempt = () => limited.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email: 'a@b.co', password: 'nope-nope-nope' } });
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await attempt()).statusCode);
    expect(codes).toEqual([401, 401, 401, 429]);
    await limited.close();
  });
});
