/**
 * Seller profile printed on estimates and tax invoices (doc 14). Stored in `settings` so
 * Admin can maintain it without a deploy. Defaults are placeholders until the owner fills them.
 */
import { eq } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { settings } from '../db/schema.js';
import { allow, writeAudit, type Ctx } from './context.js';
import { requireThat } from './errors.js';
import { GST_STATES, validGstin } from './gst.js';
import { clean, required } from './text.js';

export interface Company {
  name: string; address: string; gstin: string; stateCode: string; phone: string; email: string; bank: string; footer: string;
}

const KEY = 'company';
export const DEFAULT_COMPANY: Company = {
  name: 'P R Herbal', address: 'Jaipur, Rajasthan', gstin: '', stateCode: '08', phone: '', email: '', bank: '', footer: '',
};

export async function getCompany(tx: Tx): Promise<Company> {
  const [row] = await tx.select().from(settings).where(eq(settings.key, KEY));
  return { ...DEFAULT_COMPANY, ...(row?.value as Partial<Company> | undefined) };
}

export async function saveCompany({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin');
  const gstinInput = clean(data.gstin).toUpperCase();
  const gstin = validGstin(gstinInput);
  requireThat(!gstinInput || gstin, 'Enter a valid GSTIN');
  const stateCode = gstin ? gstin.slice(0, 2) : clean(data.stateCode).slice(0, 2);
  requireThat(GST_STATES[stateCode], 'Select the seller state');
  const value: Company = {
    name: required(data.name, 'Company name').slice(0, 120), address: clean(data.address).slice(0, 400), gstin, stateCode,
    phone: clean(data.phone).slice(0, 60), email: clean(data.email).slice(0, 120), bank: clean(data.bank).slice(0, 400), footer: clean(data.footer).slice(0, 300),
  };
  await tx.insert(settings).values({ key: KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
  await writeAudit(tx, actor, 'company.save', null, now);
  return { ok: true };
}
