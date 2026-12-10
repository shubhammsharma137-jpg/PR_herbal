import { describe, expect, it } from 'vitest';
import { lineTax, parseInr } from '../src/domain/money.js';
import { financialYear, istDate, istTime, isWorkday } from '../src/domain/time.js';
import { formatSerial } from '../src/domain/serials.js';
import { phoneKey } from '../src/domain/text.js';

describe('money (BR-04, doc 07)', () => {
  it('parses INR text to integer paise', () => {
    expect(parseInr('100')).toBe(10000);
    expect(parseInr('0.5')).toBe(50);
    expect(parseInr('999999999.99')).toBe(99999999999);
  });
  it('rejects invalid or unsafe amounts', () => {
    for (const bad of ['', '-1', '1.234', '1e5', '1,000', '1234567890', 'abc', ' . ']) {
      expect(() => parseInr(bad)).toThrow('Enter a valid INR amount');
    }
  });
  it('reproduces the doc 07 worked example: 100 × ₹100 less ₹500 at 18%', () => {
    const gross = 100 * parseInr('100');
    const base = gross - parseInr('500');
    const tax = lineTax(base, parseInr('18'));
    expect(base).toBe(950000);
    expect(tax).toBe(171000);
    expect(base + tax).toBe(1121000);
  });
  it('rounds half-paise up', () => {
    expect(lineTax(1, 5000)).toBe(1);   // 0.5 paise → 1
    expect(lineTax(1, 4999)).toBe(0);
  });
});

describe('IST calendar and serials (BR-09)', () => {
  it('uses IST dates', () => {
    expect(istDate(Date.parse('2026-03-31T18:29:59Z'))).toBe('2026-03-31');
    expect(istDate(Date.parse('2026-03-31T18:30:00Z'))).toBe('2026-04-01');
    expect(istTime(Date.parse('2026-12-10T12:00:00Z'))).toBe('17:30');
  });
  it('rolls the financial year on 1 April IST', () => {
    expect(financialYear(Date.parse('2026-03-31T18:29:59Z'))).toBe('25-26');
    expect(financialYear(Date.parse('2026-03-31T18:30:00Z'))).toBe('26-27');
  });
  it('formats serials like the legacy system', () => {
    expect(formatSerial('EST', '26-27', 12)).toBe('PR/EST/26-27/0012');
    expect(formatSerial('INV', '26-27', 841)).toBe('INV/26-27/0841');
  });
  it('treats Sunday as the only non-workday', () => {
    expect(isWorkday('2026-12-13')).toBe(false);
    expect(isWorkday('2026-12-12')).toBe(true);
  });
});

describe('phone normalization', () => {
  it('strips +91 from 12-digit numbers', () => {
    expect(phoneKey('+91 98290 12345')).toBe('9829012345');
    expect(phoneKey('9829012345')).toBe('9829012345');
    expect(() => phoneKey('12345')).toThrow('Enter a valid phone number');
  });
});
