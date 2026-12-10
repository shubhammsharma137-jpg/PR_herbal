import { sql } from 'drizzle-orm';
import { transact, type Db } from '../db/client.js';
import { leadInactivityJob } from './leads.js';
import { reportJobs } from './people.js';

/**
 * Scheduled duties (doc 15). Each run is idempotent (notification keys dedupe), and an advisory
 * lock ensures only one API instance runs them at a time.
 */
export async function runJobs(db: Db, now = Date.now()) {
  return transact(db, async (tx) => {
    const lock = await tx.execute<{ ok: boolean }>(sql`select pg_try_advisory_xact_lock(482731) as ok`);
    if (!lock.rows[0]?.ok) return false;
    await leadInactivityJob(tx, now);
    await reportJobs(tx, now);
    return true;
  });
}

/** Runs jobs every minute even with no interactive sessions (doc 15 recommendation). */
export function startScheduler(db: Db, log: { error: (o: object, m: string) => void }, intervalMs = 60_000) {
  const tick = () => runJobs(db).catch((err) => log.error({ err: { message: (err as Error).message } }, 'scheduled jobs failed'));
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
