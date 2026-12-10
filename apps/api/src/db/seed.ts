import { sql } from 'drizzle-orm';
import type { Db } from './client.js';
import { leadStages } from './schema.js';
import { DEFAULT_STAGES } from '../domain/roles.js';

/** Idempotent reference data: default lead stages (doc 02). */
export async function seedReferenceData(db: Db) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(leadStages) as [{ n: number }];
  if (n === 0) await db.insert(leadStages).values(DEFAULT_STAGES.map((label, position) => ({ label, position })));
}
