import { sql } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { financialYear } from './time.js';

/** Document series prefixes (doc 08 `documentSeries`, plus DSG for design jobs). */
export const SERIES = {
  leads: 'LEAD', customers: 'CUST', estimates: 'EST', orders: 'ORD', receipts: 'PAY',
  invoices: 'INV', dispatches: 'DSP', leaves: 'LV', reports: 'RPT', callRequests: 'CALL', design: 'DSG',
} as const;
export type Series = (typeof SERIES)[keyof typeof SERIES];

/** Format matches legacy: `PR/EST/26-27/0001`; invoices omit the PR/ prefix: `INV/26-27/0001`. */
export function formatSerial(prefix: Series, fy: string, value: number) {
  return (prefix === 'INV' ? '' : 'PR/') + prefix + '/' + fy + '/' + String(value).padStart(4, '0');
}

/** Atomically increment the per-type, per-FY counter (BR-09). Row lock serializes concurrent issuers. */
export async function nextSerial(tx: Tx, prefix: Series, time: number): Promise<string> {
  const fy = financialYear(time);
  const result = await tx.execute<{ value: number }>(sql`
    INSERT INTO document_counters (series, fiscal_year, value) VALUES (${prefix}, ${fy}, 1)
    ON CONFLICT (series, fiscal_year) DO UPDATE SET value = document_counters.value + 1
    RETURNING value`);
  return formatSerial(prefix, fy, Number(result.rows[0]!.value));
}
