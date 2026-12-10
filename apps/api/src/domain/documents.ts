/** Shared document helpers: visibility scope, salesperson choice, line maths and snapshots (doc 08). */
import { eq } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { customers, products } from '../db/schema.js';
import { requireThat } from './errors.js';
import { applicablePrice, findPackaging, itemProductName } from './masters.js';
import { lineTax, parseInr, parsePercentBps } from './money.js';
import type { Actor } from './roles.js';
import { assignSales } from './leads.js';
import { clean } from './text.js';

export interface LineSnapshot {
  productId: number; productName: string; bottleId: number | null; bottleName: string | null; boxId: number | null; boxName: string | null;
  hsn: string; unit: string; quantity: number; rate: number; discount: number; base: number; tax: number; taxBps: number; total: number; description: string;
}

export async function findCustomer(tx: Tx, id: unknown) {
  const [row] = await tx.select().from(customers).where(eq(customers.id, Number(id)));
  requireThat(row, 'Record unavailable', 404);
  return row;
}

/** Legacy `canSeeDocument`: Sales see documents assigned to them, or to customers they own when unassigned. */
export async function canSeeDocument(tx: Tx, actor: Actor, row: { salespersonId: number | null; customerId: number }) {
  if (actor.role !== 'Sales') return true;
  if (row.salespersonId != null) return row.salespersonId === actor.id;
  return (await findCustomer(tx, row.customerId)).ownerId === actor.id;
}

/** Legacy `owned`: Admin, or the Sales owner of the record. */
export function owned(actor: Actor, row: { ownerId: number | null }) {
  requireThat(actor.role === 'Admin' || (actor.role === 'Sales' && row.ownerId === actor.id), 'Record unavailable', 404);
}

/** Legacy `documentSalesperson`: Sales may only name themselves. */
export async function documentSalesperson(tx: Tx, actor: Actor, value: unknown, fallback: number | null) {
  if (!value) return fallback ?? null;
  requireThat(actor.role !== 'Sales' || Number(value) === actor.id, 'Sales can assign only themselves', 403);
  return assignSales(tx, value, '');
}

export function snapshotFields(data: Record<string, unknown>) {
  return {
    billing: clean(data.billing), shipping: clean(data.shipping), gstin: clean(data.gstin).toUpperCase(), contact: clean(data.contact),
    placeOfSupply: clean(data.placeOfSupply).slice(0, 80),
    ...(typeof data.terms === 'string' ? { terms: clean(data.terms).slice(0, 500) } : {}),
  };
}

/** BR-04 / BR-05 line validation and maths (legacy `lineItems`). */
export async function lineItems(tx: Tx, entries: unknown, finalize: boolean): Promise<LineSnapshot[]> {
  requireThat(Array.isArray(entries) && entries.length && entries.length <= 100, 'Add 1–100 estimate items');
  const out: LineSnapshot[] = [];
  for (const entry of entries as Record<string, unknown>[]) {
    const [product] = await tx.select().from(products).where(eq(products.id, Number(entry?.product)));
    requireThat(product, 'Record unavailable', 404);
    const bottleId = entry.bottle === undefined ? product.bottleId : entry.bottle ? Number(entry.bottle) : null;
    const boxId = entry.box === undefined ? product.boxId : entry.box ? Number(entry.box) : null;
    const bottle = bottleId ? await findPackaging(tx, bottleId) : null;
    const box = boxId ? await findPackaging(tx, boxId) : null;
    requireThat(!bottle || bottle.kind === 'Bottle', 'Select bottle packaging');
    requireThat(!box || box.kind === 'Box', 'Select box packaging');
    const quantity = Number(entry.quantity);
    requireThat(Number.isInteger(quantity) && quantity > 0 && quantity <= 10000, 'Quantity must be 1–10,000');
    const rate = parseInr(entry.rate);
    const discount = parseInr(entry.discount || '0');
    const gross = rate * quantity;
    requireThat(Number.isSafeInteger(gross) && gross <= 99_999_999_999 && discount <= gross, 'Invalid line amount or discount');
    const base = gross - discount;
    const taxBps = parsePercentBps(entry.tax || '0');
    requireThat(taxBps <= 10000, 'Tax must be between 0 and 100 percent');
    const price = await applicablePrice(tx, product.id, bottle?.id ?? null, box?.id ?? null, quantity);
    requireThat(!price || base >= price.floor * quantity, 'Net unit rate after discount is below the minimum');
    if (finalize) {
      requireThat(product.status === 'Approved', 'Product approval is required before finalization');
      requireThat(price, 'Accounts must configure a minimum price before finalization');
    }
    const hsn = clean(entry.hsn);
    requireThat(!hsn || /^\d{4,8}$/.test(hsn), 'HSN/SAC must be 4–8 digits');
    const tax = lineTax(base, taxBps);
    out.push({ productId: product.id, productName: itemProductName(product), bottleId: bottle?.id ?? null, bottleName: bottle?.name ?? null,
      boxId: box?.id ?? null, boxName: box?.name ?? null, hsn, unit: clean(entry.unit).slice(0, 10), quantity, rate, discount, base, tax, taxBps,
      total: base + tax, description: clean(entry.description) });
  }
  return out;
}
