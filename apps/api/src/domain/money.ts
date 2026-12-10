import { requireThat } from './errors.js';

/**
 * Parse an INR amount entered as text ("1234.5") into integer paise.
 * Mirrors legacy `money()` (doc 08): up to 9 whole digits, up to 2 decimals.
 */
export function parseInr(value: unknown): number {
  const raw = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  requireThat(/^\d{1,9}(\.\d{1,2})?$/.test(raw), 'Enter a valid INR amount, up to two decimal places');
  const [whole, fraction = ''] = raw.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/** Basis points from a percent string ("18" → 1800). Same grammar as parseInr. */
export const parsePercentBps = (value: unknown) => parseInr(value === '' || value == null ? '0' : value);

/** BR-04: tax = floor((base × bps + 5000) / 10000), i.e. round-half-up on paise. */
export function lineTax(base: number, taxBps: number): number {
  return Math.floor((base * taxBps + 5000) / 10000);
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const formatInr = (paise: number) => inr.format(paise / 100);
