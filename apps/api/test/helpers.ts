import { sql } from 'drizzle-orm';
import { createDb, createPool, type Db } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { seedReferenceData } from '../src/db/seed.js';
import { users } from '../src/db/schema.js';
import { hashPassword } from '../src/auth/passwords.js';
import type { Role } from '../src/domain/roles.js';
import { buildApp } from '../src/http/app.js';

export const ORIGIN = 'http://crm.test';
const url = process.env.DATABASE_URL!;

/** Fresh schema per test file: drop everything, re-run real migrations. */
export async function freshDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  const admin = createPool(url);
  await admin.query('DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;');
  await admin.end();
  await runMigrations(url);
  const pool = createPool(url);
  const db = createDb(pool);
  await seedReferenceData(db);
  return { db, close: () => pool.end() };
}

export const PASSWORD = 'correct-horse-battery';
let cachedHash: string | undefined;

export async function makeUser(db: Db, role: Role, name = role + ' user', extra: Partial<typeof users.$inferInsert> = {}) {
  cachedHash ??= await hashPassword(PASSWORD);
  const [user] = await db.insert(users).values({
    name, email: name.toLowerCase().replace(/\W+/g, '.') + '@example.com', role, passwordHash: cachedHash, reportFrom: '2026-01-01', ...extra,
  }).returning();
  return user!;
}

export async function testApp(db: Db, now?: () => number, loginRateLimit = 1000) {
  return buildApp({ db, origin: ORIGIN, sessionSecret: 'x'.repeat(40), now, loginRateLimit });
}

type App = Awaited<ReturnType<typeof testApp>>;

/** Signs in through the real endpoint and returns a client bound to that session. */
export async function signIn(app: App, email: string, password = PASSWORD) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email, password } });
  if (res.statusCode !== 200) throw new Error('login failed ' + res.body);
  const cookie = res.cookies.find((c) => c.name === 'crm_session')!;
  const { csrf } = res.json() as { csrf: string };
  const headers = { origin: ORIGIN, cookie: 'crm_session=' + cookie.value, 'x-csrf-token': csrf };
  return {
    headers,
    state: () => app.inject({ method: 'GET', url: '/api/state', headers: { cookie: headers.cookie } }),
    command: (action: string, data: Record<string, unknown> = {}) =>
      app.inject({ method: 'POST', url: '/api/command', headers, payload: { action, data } }),
  };
}

export const count = async (db: Db, table: string) =>
  Number((await db.execute(sql.raw('select count(*)::int as n from ' + table))).rows[0]!.n);

import { transact } from '../src/db/client.js';
import { runCommand } from '../src/domain/commands.js';
import { toActor } from '../src/domain/context.js';
import { view } from '../src/domain/view.js';

export const T0 = Date.parse('2026-12-10T05:00:00Z'); // Thursday 10:30 IST

/** Run a command directly through the domain layer, in a real transaction. */
export function as(db: Db, user: typeof users.$inferSelect) {
  return {
    run: (action: string, data: Record<string, unknown> = {}, now = T0) =>
      transact(db, (tx) => runCommand({ tx, actor: toActor(user), now }, action, data)) as Promise<any>,
    view: (now = T0) => transact(db, (tx) => view(tx, toActor(user), now)) as Promise<any>,
  };
}
