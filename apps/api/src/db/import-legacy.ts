/**
 * CLI: import a legacy CRM JSON export into a fresh database.
 *   pnpm --filter @crm/api import:legacy /path/to/legacy-state.json [--reports-from=YYYY-MM-DD]
 * --reports-from: cutover date from which imported Sales users must file daily reports
 * (avoids locking staff out for days that fell in the migration window).
 * Use the D1 `state` JSON (the object with users, leads, customers …), not the
 * role-projected /api/export file, which omits other users' records.
 */
import { readFileSync } from 'node:fs';
import { createDb, createPool } from './client.js';
import { runMigrations } from './migrate.js';
import { seedReferenceData } from './seed.js';
import { importLegacy } from '../migration/legacy.js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const reportsFrom = args.find((a) => a.startsWith('--reports-from='))?.split('=')[1];
if (!file) { console.error('Usage: import:legacy <legacy-state.json>'); process.exit(2); }
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is required'); process.exit(2); }

const input = JSON.parse(readFileSync(file, 'utf8'));
await runMigrations(url);
const pool = createPool(url);
try {
  const db = createDb(pool);
  const summary = await importLegacy(db, input, Date.now(), { reportsFrom });
  await seedReferenceData(db);
  console.log('Legacy import complete.');
  console.table(summary.counts);
  for (const w of summary.warnings) console.warn('Warning: ' + w);
  console.log('Next: set CRM_OWNER_EMAIL to an imported Admin email and CRM_OWNER_PASSWORD, start the app, then reset other users\' passwords from Security.');
} catch (err) {
  console.error('Import failed, nothing was written: ' + (err as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
