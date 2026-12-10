import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { Db } from '../src/db/client.js';
import { customerContacts, customers, estimateLines, estimates, leads, products } from '../src/db/schema.js';
import { as, freshDb, makeUser } from './helpers.js';

let db: Db; let close: (() => Promise<void>) | undefined;
beforeEach(async () => { await close?.(); ({ db, close } = await freshDb()); });
afterAll(async () => { await close?.(); });

async function setup() {
  const adminUser = await makeUser(db, 'Admin');
  const salesUser = await makeUser(db, 'Sales', 'Sales One');
  const admin = as(db, adminUser);
  const { id: bottle } = await admin.run('packaging.add', { name: '60cc HDPE', kind: 'Bottle' });
  const { id: box } = await admin.run('packaging.add', { name: 'Mono carton', kind: 'Box' });
  const { id: product } = await admin.run('product.add', { category: 'Capsule', name: 'Ashwagandha', strengthMg: '500', packingSize: '60', bottle, boxType: 'Paper Box', box });
  await admin.run('price.set', { product, bottle, box, from: '1', floor: '96' });
  await admin.run('price.set', { product, bottle, box, from: '500', floor: '90', suggested: '95' });
  const { id: customer } = await admin.run('customer.add', { name: 'Verma Ayurveda', phone: '9829000001', salesperson: salesUser.id, billing: 'MI Road, Jaipur', gstin: '08abcde1234f1z5' });
  return { adminUser, salesUser, admin, sales: as(db, salesUser), bottle, box, product, customer };
}
const line = (product: number, over: Record<string, unknown> = {}) => ({ product, quantity: '100', rate: '100', discount: '400', tax: '18', hsn: '30049011', unit: 'Pcs', ...over });

describe('masters (M13)', () => {
  it('T22: category-specific variants, duplicate detection and old products stay configurable', async () => {
    const { admin, bottle, box, product } = await setup();
    const row = (await db.select().from(products).where(eq(products.id, product)))[0]!;
    expect(row).toMatchObject({ category: 'Capsule', strengthMg: 500, packingSize: 60, status: 'Approved' });
    await expect(admin.run('product.add', { category: 'Capsule', name: 'ashwagandha', strengthMg: '500', packingSize: '60', bottle, boxType: 'Paper Box', box }))
      .rejects.toThrow('This product variant already exists');
    await expect(admin.run('product.add', { category: 'Elixir', name: 'X', packingSize: '1', bottle, boxType: 'No box' })).rejects.toThrow('Select a product category');
    await expect(admin.run('product.add', { category: 'Capsule', name: 'X', packingSize: '60', strengthMg: '0', bottle, boxType: 'No box' })).rejects.toThrow('strength in mg');
    // Juice has no strength; "No box" drops the box packaging
    const { id: juice } = await admin.run('product.add', { category: 'Juice', name: 'Giloy', packingSize: '500', strengthMg: '999', bottle, boxType: 'No box', box });
    expect((await db.select().from(products).where(eq(products.id, juice)))[0]).toMatchObject({ strengthMg: null, boxId: null });
    // A legacy uncategorized product can be configured into a variant
    const [legacy] = await db.insert(products).values({ name: 'Old Triphala', status: 'Approved' }).returning();
    await admin.run('product.configure', { id: legacy!.id, category: 'Powder', name: 'Triphala', packingSize: '200', bottle, boxType: 'No box' });
    expect((await db.select().from(products).where(eq(products.id, legacy!.id)))[0]!.category).toBe('Powder');
  });

  it('Sales product requests start Pending and need finance review with a reason to reject', async () => {
    const { sales, admin, bottle } = await setup();
    const { id } = await sales.run('product.add', { category: 'Drop', name: 'Tulsi', packingSize: '30', bottle, boxType: 'No box' });
    expect((await db.select().from(products).where(eq(products.id, id)))[0]!.status).toBe('Pending');
    await expect(sales.run('product.review', { id, approve: true })).rejects.toThrow('Access denied');
    await expect(admin.run('product.review', { id, approve: false })).rejects.toThrow('Rejection reason is required');
    await admin.run('product.review', { id, approve: false, reason: 'Not manufactured' });
    await expect(admin.run('product.review', { id, approve: true })).rejects.toThrow('Product is already decided');
  });

  it('price tiers upsert on the exact key and only finance can set them', async () => {
    const { admin, sales, product, bottle, box } = await setup();
    await admin.run('price.set', { product, bottle, box, from: '1', floor: '97' });
    const v = await admin.view();
    expect(v.prices.filter((p: any) => p.fromQty === 1)).toHaveLength(1);
    expect(v.prices.find((p: any) => p.fromQty === 1).floor).toBe(9700);
    await expect(sales.run('price.set', { product, from: '1', floor: '1' })).rejects.toThrow('Access denied');
    await expect(admin.run('price.set', { product, from: '0', floor: '1' })).rejects.toThrow('Quantity tier must be positive');
  });
});

describe('customers (M05)', () => {
  it('rejects duplicate phones, scopes Sales and records contact corrections', async () => {
    const { admin, sales, salesUser, customer } = await setup();
    await expect(sales.run('customer.add', { name: 'Dup', phone: '+91 9829000001' })).rejects.toThrow('A customer with this phone already exists');
    const other = await makeUser(db, 'Sales', 'Sales Two');
    await expect(sales.run('customer.add', { name: 'X', phone: '9000000009', salesperson: other.id })).rejects.toThrow('Sales can assign only themselves');
    await sales.run('customer.contact', { id: customer, name: 'Purchase', phone: '9811111111' });
    await expect(as(db, other).run('customer.contact', { id: customer, name: 'x', phone: '9811111112' })).rejects.toThrow('Record unavailable');
    const [contact] = await db.select().from(customerContacts);
    await expect(sales.run('customer.contact', { id: customer, contactId: contact!.id, name: 'Fixed', phone: '9811111113' })).rejects.toThrow('Access denied');
    await admin.run('customer.contact', { id: customer, contactId: contact!.id, name: 'Fixed', phone: '9811111113' });
    const contacts = await db.select().from(customerContacts).orderBy(customerContacts.id);
    expect(contacts.map((c) => [c.name, c.active])).toEqual([['Purchase', false], ['Fixed', true]]);
    await sales.run('customer.address', { id: customer, kind: 'Shipping', address: 'Sitapura Industrial Area' });
    const view = await sales.view();
    expect(view.customers[0].addresses).toEqual(['Sitapura Industrial Area']);
    expect(view.customers[0].ownerId).toBe(salesUser.id);
    expect((await as(db, other).view()).customers).toHaveLength(0);
  });
});

describe('estimates (M06)', () => {
  it('reproduces the doc 07 line maths and stores an immutable snapshot', async () => {
    const { admin, sales, product, customer, bottle, box } = await setup();
    await admin.run('price.set', { product, bottle, box, from: '1', floor: '90' });
    const { id } = await sales.run('estimate.save', { customer, lines: [line(product, { discount: '500' })], placeOfSupply: '08-Rajasthan', terms: '50% advance' });
    const [est] = await db.select().from(estimates).where(eq(estimates.id, id));
    const [l] = await db.select().from(estimateLines).where(eq(estimateLines.estimateId, id));
    expect(l).toMatchObject({ base: 950000, tax: 171000, total: 1121000, taxBps: 1800, productName: 'Ashwagandha (500 mg, 60 capsules)', bottleName: '60cc HDPE', boxName: 'Mono carton' });
    expect(est).toMatchObject({ status: 'Draft', total: 1121000, serial: 'PR/EST/26-27/0001' });
    expect(est!.details).toMatchObject({ buyerName: 'Verma Ayurveda', placeOfSupply: '08-Rajasthan', terms: '50% advance' });
  });

  it('T05: the price floor uses the discounted net unit rate and the highest matching tier', async () => {
    const { sales, product, customer } = await setup();
    // ₹96 floor at qty 100: 100 × ₹100 − ₹500 = ₹95 net per unit → rejected
    await expect(sales.run('estimate.save', { customer, lines: [line(product, { discount: '500' })] })).rejects.toThrow('Net unit rate after discount is below the minimum');
    await sales.run('estimate.save', { customer, lines: [line(product, { discount: '400' })] });
    // qty 500 uses the ₹90 tier
    await sales.run('estimate.save', { customer, lines: [line(product, { quantity: '500', rate: '91', discount: '0' })] });
  });

  it('validates quantities, discount, tax and HSN', async () => {
    const { sales, product, customer } = await setup();
    const save = (over: Record<string, unknown>) => sales.run('estimate.save', { customer, lines: [line(product, over)] });
    await expect(save({ quantity: '0' })).rejects.toThrow('Quantity must be 1–10,000');
    await expect(save({ quantity: '2.5' })).rejects.toThrow('Quantity must be 1–10,000');
    await expect(save({ discount: '20000' })).rejects.toThrow('Invalid line amount or discount');
    await expect(save({ tax: '101' })).rejects.toThrow('Tax must be between 0 and 100 percent');
    await expect(save({ hsn: '12' })).rejects.toThrow('HSN/SAC must be 4–8 digits');
    await expect(save({ rate: '10.999' })).rejects.toThrow('Enter a valid INR amount');
    await expect(sales.run('estimate.save', { customer, lines: [] })).rejects.toThrow('Add 1–100 estimate items');
  });

  it('finalization needs an approved product and a configured floor; only drafts are editable', async () => {
    const { admin, sales, product, customer, bottle } = await setup();
    const { id: pending } = await sales.run('product.add', { category: 'Drop', name: 'Tulsi', packingSize: '30', bottle, boxType: 'No box' });
    await expect(sales.run('estimate.save', { customer, finalize: true, lines: [line(pending, { discount: '0' })] })).rejects.toThrow('Product approval is required before finalization');
    await admin.run('product.review', { id: pending, approve: true });
    await expect(sales.run('estimate.save', { customer, finalize: true, lines: [line(pending, { discount: '0' })] })).rejects.toThrow('Accounts must configure a minimum price before finalization');
    const { id } = await sales.run('estimate.save', { customer, lines: [line(product, { discount: '0' })] });
    await sales.run('estimate.save', { id, lines: [line(product, { quantity: '200', discount: '0' })], finalize: true });
    const [est] = await db.select().from(estimates).where(eq(estimates.id, id));
    expect(est).toMatchObject({ status: 'Final', total: 2360000 });
    expect(await db.select().from(estimateLines).where(eq(estimateLines.estimateId, id))).toHaveLength(1);
    await expect(sales.run('estimate.save', { id, lines: [line(product)] })).rejects.toThrow('Only drafts can be edited');
  });

  it('converts a lead into a customer on its first estimate and links it', async () => {
    const { sales, salesUser, product } = await setup();
    const { id: lead } = await sales.run('lead.add', { customerName: 'Rahul Gupta', phone: '9829000002', productRequirement: 'Capsules' });
    const { id } = await sales.run('estimate.save', { lead, lines: [line(product, { discount: '0' })], billing: 'C-Scheme' });
    const [l] = await db.select().from(leads).where(eq(leads.id, lead));
    expect(l).toMatchObject({ converted: true });
    const [c] = await db.select().from(customers).where(eq(customers.id, l!.customerId!));
    expect(c).toMatchObject({ name: 'Rahul Gupta', phone: '9829000002', ownerId: salesUser.id, billing: 'C-Scheme' });
    expect((await db.select().from(estimates).where(eq(estimates.id, id)))[0]!.customerId).toBe(c!.id);
  });

  it('T17 (estimates): direct estimates need no lead and respect assignment scope', async () => {
    const { admin, sales, product, customer, salesUser } = await setup();
    const other = await makeUser(db, 'Sales', 'Sales Two');
    await expect(as(db, other).run('estimate.save', { customer, lines: [line(product, { discount: '0' })] })).rejects.toThrow('Record unavailable');
    // Admin can assign the document to another salesperson; that salesperson then sees it
    const { id } = await admin.run('estimate.save', { customer, salesperson: other.id, lines: [line(product, { discount: '0' })] });
    expect((await as(db, other).view()).estimates.map((e: any) => e.id)).toEqual([id]);
    expect((await as(db, other).view()).documentCustomers).toEqual([{ id: customer, name: 'Verma Ayurveda' }]);
    expect((await sales.view()).estimates).toHaveLength(0);
    expect(salesUser.id).not.toBe(other.id);
    // Designing never receives estimates or customers
    const d = await as(db, await makeUser(db, 'Designing')).view();
    expect(d.estimates).toBeUndefined();
    expect(d.customers).toBeUndefined();
  });

  it('a lead missing its product requirement cannot be quoted', async () => {
    const { admin, product } = await setup();
    const [l] = await db.insert(leads).values({ serial: 'L1', name: 'X', phone: '9000000001', stage: 'New Lead', activityAt: new Date(), needsProductRequirement: true }).returning();
    await expect(admin.run('estimate.save', { lead: l!.id, lines: [line(product, { discount: '0' })] })).rejects.toThrow('Add the product requirement before creating an estimate');
  });
});
