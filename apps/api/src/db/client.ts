import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';
import { Rejection } from '../domain/errors.js';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export function createPool(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('DATABASE_URL is required');
  return new pg.Pool({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? 10) });
}

export const createDb = (pool: pg.Pool): Db => drizzle(pool, { schema });

const RETRYABLE = new Set(['40001', '40P01']); // serialization_failure, deadlock_detected

/**
 * Run `work` in a SERIALIZABLE transaction, retrying on serialization conflicts.
 * Matches the legacy compare-and-swap semantics (doc 09): up to ten attempts, then 409.
 * All domain writes, ledger entries and audit rows commit together or not at all.
 */
export async function transact<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      return await db.transaction(work, { isolationLevel: 'serializable' });
    } catch (error) {
      const code = (error as { code?: string; cause?: { code?: string } }).code
        ?? (error as { cause?: { code?: string } }).cause?.code;
      if (code && RETRYABLE.has(code)) {
        await new Promise((r) => setTimeout(r, 5 + Math.random() * 20 * (attempt + 1)));
        continue;
      }
      // Malformed client input that reached SQL (e.g. a non-numeric id, an unknown enum value,
      // an id that does not exist): the transaction rolled back; answer 422, not a server fault.
      if (code && (code.startsWith('22') || code === '23503')) throw new Rejection(code === '23503' ? 'Referenced record unavailable' : 'Invalid request data', 422);
      throw error;
    }
  }
  throw new Rejection('Workspace is busy. Retry your request.', 409);
}
