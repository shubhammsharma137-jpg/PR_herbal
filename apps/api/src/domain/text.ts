import { requireThat } from './errors.js';

/** Trim and cap free text at 4000 chars; non-strings become ''. (legacy `clean`) */
export const clean = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 4000) : '');

export function required(value: unknown, label: string): string {
  const result = clean(value);
  requireThat(result, label + ' is required');
  return result;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Normalize to digits; 12-digit +91 numbers drop the country code. (legacy `phoneKey`) */
export function phoneKey(value: unknown): string {
  const number = required(value, 'Phone').replace(/\D/g, '');
  requireThat(/^\d{10,15}$/.test(number), 'Enter a valid phone number');
  return number.length === 12 && number.startsWith('91') ? number.slice(2) : number;
}
