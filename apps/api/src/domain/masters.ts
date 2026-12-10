/**
 * Masters (M13): product variants, approvals, packaging, price-floor tiers and stock.
 * Mirrors doc 08 `productSetup`, `product.*`, `packaging.add`, `price.set`, `stock.set` and BR-05.
 */
import { and, asc, eq, isNull, lte, ne, sql, desc } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { invoiceLines, packaging, prices, products, stock } from '../db/schema.js';
import { allow, writeAudit, type Ctx } from './context.js';
import { requireThat } from './errors.js';
import { parseInr } from './money.js';
import { clean, required } from './text.js';

export const PRODUCT_CATEGORIES: Record<string, { unit: string; sizes: number[]; strength?: boolean }> = {
  Juice: { unit: 'mL', sizes: [100, 200, 500, 1000] },
  Capsule: { unit: 'capsules', sizes: [30, 60, 90], strength: true },
  Tablet: { unit: 'tablets', sizes: [30, 60, 90], strength: true },
  Powder: { unit: 'g', sizes: [50, 100, 200, 500, 1000] },
  Drop: { unit: 'mL', sizes: [20, 30, 50, 100] },
  Syrup: { unit: 'mL', sizes: [100, 200, 500, 1000] },
};
export const BOX_TYPES = ['Paper Box', 'Tube Box', 'No box'];

type Product = typeof products.$inferSelect;

export async function findPackaging(tx: Tx, id: unknown) {
  const [row] = await tx.select().from(packaging).where(eq(packaging.id, Number(id)));
  requireThat(row, 'Record unavailable', 404);
  return row;
}

async function productSetup(tx: Tx, data: Record<string, unknown>, id?: number) {
  const name = required(data.name, 'Product name').slice(0, 200);
  const category = clean(data.category);
  requireThat(Object.hasOwn(PRODUCT_CATEGORIES, category), 'Select a product category');
  const packingSize = Number(data.packingSize);
  requireThat(Number.isSafeInteger(packingSize) && packingSize > 0, 'Enter a positive whole-number packing size');
  const strengthMg = PRODUCT_CATEGORIES[category]!.strength ? Number(data.strengthMg) : null;
  requireThat(strengthMg === null || (Number.isSafeInteger(strengthMg) && strengthMg > 0), 'Enter a positive whole-number strength in mg');
  const bottle = await findPackaging(tx, data.bottle);
  requireThat(bottle.kind === 'Bottle', 'Select a bottle');
  const boxType = clean(data.boxType);
  requireThat(BOX_TYPES.includes(boxType), 'Select a box type');
  const box = data.box && boxType !== 'No box' ? await findPackaging(tx, data.box) : null;
  requireThat(!box || box.kind === 'Box', 'Select a box packaging option');
  const fields = { name, category, packingSize, strengthMg, bottleId: bottle.id, boxId: box?.id ?? null, boxType };
  const same = await tx.select({ id: products.id }).from(products).where(and(
    sql`lower(${products.name}) = ${name.toLowerCase()}`, eq(products.category, category), eq(products.packingSize, packingSize),
    strengthMg === null ? isNull(products.strengthMg) : eq(products.strengthMg, strengthMg), eq(products.bottleId, bottle.id),
    box ? eq(products.boxId, box.id) : isNull(products.boxId), eq(products.boxType, boxType), id ? ne(products.id, id) : sql`true`));
  requireThat(!same.length, 'This product variant already exists');
  return fields;
}

/** "Ashwagandha (500 mg, 60 capsules)" — the snapshot name used on documents. */
export function itemProductName(row: Product) {
  const category = row.category ? PRODUCT_CATEGORIES[row.category] : undefined;
  if (!category || !row.packingSize) return row.name;
  const variants = [row.strengthMg ? row.strengthMg + ' mg' : '', row.packingSize + ' ' + category.unit].filter(Boolean);
  return row.name + ' (' + variants.join(', ') + ')';
}

export async function addProduct({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts', 'Sales');
  const [row] = await tx.insert(products).values({ ...(await productSetup(tx, data)), status: actor.role === 'Sales' ? 'Pending' : 'Approved', createdAt: new Date(now) }).returning();
  await writeAudit(tx, actor, 'product.add', row!.id, now);
  return { id: row!.id };
}

export async function configureProduct({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts');
  const [row] = await tx.select().from(products).where(eq(products.id, Number(data.id)));
  requireThat(row, 'Record unavailable', 404);
  await tx.update(products).set(await productSetup(tx, data, row.id)).where(eq(products.id, row.id));
  await writeAudit(tx, actor, 'product.configure', row.id, now);
  return { id: row.id };
}

export async function reviewProduct({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts');
  const [row] = await tx.select().from(products).where(eq(products.id, Number(data.id))).for('update');
  requireThat(row, 'Record unavailable', 404);
  requireThat(row.status === 'Pending', 'Product is already decided');
  const approve = data.approve === true;
  const reason = approve ? '' : required(data.reason, 'Rejection reason');
  await tx.update(products).set({ status: approve ? 'Approved' : 'Rejected', reason }).where(eq(products.id, row.id));
  await writeAudit(tx, actor, 'product.review', row.id, now, (approve ? 'Approved' : 'Rejected') + ' ' + reason);
  return { id: row.id };
}

export async function addPackaging({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin');
  requireThat(data.kind === 'Bottle' || data.kind === 'Box', 'Select a packaging type');
  const [row] = await tx.insert(packaging).values({ name: required(data.name, 'Packaging').slice(0, 120), kind: data.kind }).returning();
  await writeAudit(tx, actor, 'packaging.add', row!.id, now);
  return { id: row!.id };
}

export async function setPrice({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts');
  const [product] = await tx.select().from(products).where(eq(products.id, Number(data.product)));
  requireThat(product, 'Record unavailable', 404);
  const bottle = data.bottle ? await findPackaging(tx, data.bottle) : null;
  const box = data.box ? await findPackaging(tx, data.box) : null;
  requireThat(!bottle || bottle.kind === 'Bottle', 'Select a bottle');
  requireThat(!box || box.kind === 'Box', 'Select a box');
  const fromQty = Number(data.from);
  requireThat(Number.isInteger(fromQty) && fromQty > 0, 'Quantity tier must be positive');
  const values = { floor: parseInr(data.floor), suggested: data.suggested ? parseInr(data.suggested) : null };
  const key = and(eq(prices.productId, product.id), bottle ? eq(prices.bottleId, bottle.id) : isNull(prices.bottleId),
    box ? eq(prices.boxId, box.id) : isNull(prices.boxId), eq(prices.fromQty, fromQty));
  const [existing] = await tx.select().from(prices).where(key).for('update');
  let id: number;
  if (existing) { await tx.update(prices).set(values).where(eq(prices.id, existing.id)); id = existing.id; }
  else id = (await tx.insert(prices).values({ productId: product.id, bottleId: bottle?.id ?? null, boxId: box?.id ?? null, fromQty, ...values }).returning())[0]!.id;
  await writeAudit(tx, actor, 'price.set', id, now, JSON.stringify({ before: existing ? { floor: existing.floor, suggested: existing.suggested } : null, after: values }));
  return { id };
}

export async function setStock({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin');
  const name = required(data.name, 'Material name').slice(0, 120);
  const unit = required(data.unit, 'Unit').slice(0, 20);
  const available = parseInr(data.available); // hundredths, same grammar as money
  const [existing] = await tx.select().from(stock).where(and(sql`lower(${stock.name}) = ${name.toLowerCase()}`, eq(stock.unit, unit))).for('update');
  let id: number;
  if (existing) { await tx.update(stock).set({ available }).where(eq(stock.id, existing.id)); id = existing.id; }
  else id = (await tx.insert(stock).values({ name, unit, available }).returning())[0]!.id;
  await writeAudit(tx, actor, 'stock.set', id, now, JSON.stringify({ before: existing?.available ?? null, after: available }));
  return { id };
}

/** BR-05: highest tier with starting quantity ≤ qty for the exact product/bottle/box. */
export async function applicablePrice(tx: Tx, productId: number, bottleId: number | null, boxId: number | null, quantity: number) {
  const [rule] = await tx.select().from(prices).where(and(eq(prices.productId, productId),
    bottleId ? eq(prices.bottleId, bottleId) : isNull(prices.bottleId), boxId ? eq(prices.boxId, boxId) : isNull(prices.boxId),
    lte(prices.fromQty, quantity))).orderBy(desc(prices.fromQty)).limit(1);
  return rule ?? null;
}

/**
 * Price list with BR-05 historical weighted rate: sum(invoice bases)/sum(qty) over invoice
 * lines whose applicable tier (under current definitions) is this rule.
 */
export async function pricesView(tx: Tx) {
  const rules = await tx.select().from(prices).orderBy(asc(prices.productId), asc(prices.fromQty));
  const lines = await tx.select({ productId: invoiceLines.productId, bottleId: invoiceLines.bottleId, boxId: invoiceLines.boxId, quantity: invoiceLines.quantity, base: invoiceLines.base }).from(invoiceLines);
  const totals = new Map<number, { qty: number; base: number }>();
  for (const line of lines) {
    const rule = rules.filter((r) => r.productId === line.productId && r.bottleId === line.bottleId && r.boxId === line.boxId && r.fromQty <= line.quantity)
      .sort((a, b) => b.fromQty - a.fromQty)[0];
    if (!rule) continue;
    const t = totals.get(rule.id) ?? { qty: 0, base: 0 };
    t.qty += line.quantity; t.base += line.base;
    totals.set(rule.id, t);
  }
  return rules.map((r) => { const t = totals.get(r.id); return { ...r, weighted: t?.qty ? Math.round(t.base / t.qty) : null }; });
}

export async function mastersView(tx: Tx) {
  return {
    products: await tx.select().from(products).orderBy(asc(products.name), asc(products.id)),
    productCategories: PRODUCT_CATEGORIES,
    boxTypes: BOX_TYPES,
    packaging: await tx.select().from(packaging).orderBy(asc(packaging.kind), asc(packaging.name)),
    prices: await pricesView(tx),
  };
}
