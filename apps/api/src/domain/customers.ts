/** Customers (M05): accounts, contacts, addresses, reassignment (doc 08 `customer.*`). */
import { and, asc, eq, inArray, or } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { customerAddresses, customerContacts, customers, leads } from '../db/schema.js';
import { allow, writeAudit, type Ctx } from './context.js';
import { documentSalesperson, findCustomer, owned } from './documents.js';
import { requireThat } from './errors.js';
import { assignSales } from './leads.js';
import type { Actor } from './roles.js';
import { nextSerial } from './serials.js';
import { clean, phoneKey, required } from './text.js';
import { istDate } from './time.js';

export async function addCustomer({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Accounts', 'Sales');
  const phone = phoneKey(data.phone);
  const [dup] = await tx.select({ id: customers.id }).from(customers).where(eq(customers.phone, phone));
  requireThat(!dup, 'A customer with this phone already exists');
  const owner = await documentSalesperson(tx, actor, data.salesperson, actor.role === 'Sales' ? actor.id : null);
  requireThat(owner, 'Select a salesperson');
  const [row] = await tx.insert(customers).values({
    serial: await nextSerial(tx, 'CUST', now), name: required(data.name, 'Customer name').slice(0, 200), phone,
    email: clean(data.email).toLowerCase(), ownerId: owner, billing: clean(data.billing), gstin: clean(data.gstin).toUpperCase(), createdAt: new Date(now),
  }).returning();
  await writeAudit(tx, actor, 'customer.add', row!.id, now);
  return { id: row!.id };
}

export async function assignCustomer({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin');
  const customer = await findCustomer(tx, data.id);
  const owner = await assignSales(tx, data.owner, istDate(now));
  requireThat(owner, 'Select an active Sales user');
  await tx.update(customers).set({ ownerId: owner }).where(eq(customers.id, customer.id));
  await tx.update(leads).set({ ownerId: owner }).where(eq(leads.customerId, customer.id));
  await writeAudit(tx, actor, 'customer.assign', customer.id, now, JSON.stringify({ previousOwner: customer.ownerId, owner }));
  return { id: customer.id };
}

/** Add a contact; Admin may correct one (the old one is deactivated, never deleted). */
export async function customerContact({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const customer = await findCustomer(tx, data.id);
  owned(actor, customer);
  let detail = '';
  if (data.contactId) {
    allow(actor, 'Admin');
    const [contact] = await tx.select().from(customerContacts).where(and(eq(customerContacts.id, Number(data.contactId)), eq(customerContacts.customerId, customer.id)));
    requireThat(contact, 'Contact unavailable', 404);
    detail = JSON.stringify({ name: contact.name, phone: contact.phone });
    await tx.update(customerContacts).set({ active: false }).where(eq(customerContacts.id, contact.id));
    if (data.inactive === true) { await writeAudit(tx, actor, 'customer.contact', customer.id, now, detail); return { id: customer.id }; }
  }
  const values = { name: required(data.name, 'Contact name').slice(0, 200), phone: phoneKey(data.phone) };
  await tx.insert(customerContacts).values({ customerId: customer.id, ...values, createdAt: new Date(now) });
  await writeAudit(tx, actor, 'customer.contact', customer.id, now, detail + JSON.stringify(values));
  return { id: customer.id };
}

export async function customerAddress({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Sales');
  const customer = await findCustomer(tx, data.id);
  owned(actor, customer);
  const address = required(data.address, 'Address').slice(0, 1000);
  const patch: Partial<typeof customers.$inferInsert> = {};
  if (data.kind === 'Billing') patch.billing = address;
  else await tx.insert(customerAddresses).values({ customerId: customer.id, address, createdAt: new Date(now) }).onConflictDoNothing();
  if (data.gstin) patch.gstin = clean(data.gstin).toUpperCase();
  if (Object.keys(patch).length) await tx.update(customers).set(patch).where(eq(customers.id, customer.id));
  await writeAudit(tx, actor, 'customer.address', customer.id, now);
  return { id: customer.id };
}

/** Customers visible to the actor with nested contacts/addresses (balances join in slice 4). */
export async function customersView(tx: Tx, actor: Actor, extraIds: number[] = []) {
  const scope = actor.role === 'Sales' ? or(eq(customers.ownerId, actor.id), extraIds.length ? inArray(customers.id, extraIds) : undefined) : undefined;
  const rows = await tx.select().from(customers).where(scope).orderBy(asc(customers.name));
  const ids = rows.map((r) => r.id);
  const contacts = ids.length ? await tx.select().from(customerContacts).where(inArray(customerContacts.customerId, ids)) : [];
  const addresses = ids.length ? await tx.select().from(customerAddresses).where(inArray(customerAddresses.customerId, ids)) : [];
  return rows.map((r) => ({
    ...r,
    contacts: contacts.filter((c) => c.customerId === r.id),
    addresses: addresses.filter((a) => a.customerId === r.id).map((a) => a.address),
  }));
}
