/** Estimates (M06): draft/final quotations with historical snapshots (doc 08 `estimate.*`). */
import { asc, desc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { customers, estimateLines, estimates, invoiceLines, invoices, leads } from '../db/schema.js';
import { allow, writeAudit, type Ctx } from './context.js';
import { canSeeDocument, documentSalesperson, findCustomer, lineItems, owned, snapshotFields, type LineSnapshot } from './documents.js';
import { requireThat } from './errors.js';
import { leadFor } from './leads.js';
import { applicablePrice } from './masters.js';
import type { Actor } from './roles.js';
import { nextSerial } from './serials.js';
import { clean } from './text.js';

const asInput = (l: LineSnapshot) => ({ product: l.productId, bottle: l.bottleId, box: l.boxId, quantity: l.quantity, hsn: l.hsn, unit: l.unit,
  description: l.description, rate: (l.rate / 100).toFixed(2), discount: (l.discount / 100).toFixed(2), tax: (l.taxBps / 100).toFixed(2) });

export async function saveEstimate(ctx: Ctx, data: Record<string, unknown>) {
  const { tx, actor, now } = ctx;
  allow(actor, 'Admin', 'Sales');
  let existing: typeof estimates.$inferSelect | undefined;
  if (data.id) {
    [existing] = await tx.select().from(estimates).where(eq(estimates.id, Number(data.id))).for('update');
    requireThat(existing, 'Record unavailable', 404);
    requireThat(existing.status === 'Draft', 'Only drafts can be edited');
  }
  const lead = existing || data.customer ? null : await leadFor(tx, actor, data.lead);
  requireThat(!lead?.needsProductRequirement, 'Add the product requirement before creating an estimate');
  const customerId = existing?.customerId ?? data.customer ?? lead?.customerId;
  let customer = customerId ? await findCustomer(tx, customerId) : null;
  if (!customer && lead) {
    // Match an existing account by phone or email before creating one from the lead.
    const [match] = await tx.select().from(customers).where(lead.phone ? eq(customers.phone, lead.phone) : eq(customers.email, lead.email || '\u0000')).limit(1);
    customer = match ?? null;
  }
  if (customer) {
    if (existing) requireThat(await canSeeDocument(tx, actor, existing), 'Record unavailable', 404);
    else owned(actor, customer);
  } else {
    requireThat(lead!.ownerId, 'Assign the lead before creating an estimate');
    requireThat(lead!.phone, 'A phone number is required to create a customer');
    const [created] = await tx.insert(customers).values({
      serial: await nextSerial(tx, 'CUST', now), name: lead!.name, phone: lead!.phone!, email: lead!.email, ownerId: lead!.ownerId,
      billing: clean(data.billing), gstin: clean(data.gstin).toUpperCase(), createdAt: new Date(now),
    }).returning();
    customer = created!;
  }
  if (lead) await tx.update(leads).set({ customerId: customer!.id, converted: true }).where(eq(leads.id, lead.id));
  const finalize = data.finalize === true;
  const lines = await lineItems(tx, data.lines, finalize);
  const salesperson = await documentSalesperson(tx, actor, data.salesperson, existing?.salespersonId ?? customer!.ownerId);
  const fields = {
    customerId: customer!.id, salespersonId: salesperson, status: finalize ? 'Final' as const : 'Draft' as const,
    total: lines.reduce((s, l) => s + l.total, 0), details: { ...snapshotFields(data), buyerName: customer!.name }, updatedAt: new Date(now),
  };
  let id: number;
  if (existing) {
    await tx.update(estimates).set(fields).where(eq(estimates.id, existing.id));
    await tx.delete(estimateLines).where(eq(estimateLines.estimateId, existing.id));
    id = existing.id;
  } else {
    id = (await tx.insert(estimates).values({ ...fields, serial: await nextSerial(tx, 'EST', now), createdAt: new Date(now) }).returning())[0]!.id;
  }
  await tx.insert(estimateLines).values(lines.map((l, position) => ({ ...l, position, estimateId: id })));
  await writeAudit(tx, actor, 'estimate.save', id, now);
  return { id };
}

/** Copy an invoice into a new draft, lifting any line below the current floor to the floor (legacy `estimate.repeat`). */
export async function repeatEstimate(ctx: Ctx, data: Record<string, unknown>) {
  const { tx, actor } = ctx;
  allow(actor, 'Admin', 'Sales');
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, Number(data.invoice)));
  requireThat(invoice, 'Record unavailable', 404);
  requireThat(await canSeeDocument(tx, actor, invoice), 'Record unavailable', 404);
  const customer = await findCustomer(tx, invoice.customerId);
  owned(actor, customer);
  const lines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoice.id)).orderBy(asc(invoiceLines.position));
  const inputs = [];
  for (const line of lines) {
    const price = await applicablePrice(tx, line.productId, line.bottleId, line.boxId, line.quantity);
    inputs.push(!price || line.base >= price.floor * line.quantity ? asInput(line) : asInput({ ...line, rate: price.floor, discount: 0 }));
  }
  return saveEstimate(ctx, { ...(invoice.details as Record<string, unknown>), customer: customer.id, lines: inputs });
}

export async function estimatesView(tx: Tx, actor: Actor) {
  let rows = await tx.select().from(estimates).orderBy(desc(estimates.id));
  if (actor.role === 'Sales') {
    const own = new Set((await tx.select({ id: customers.id }).from(customers).where(eq(customers.ownerId, actor.id))).map((c) => c.id));
    rows = rows.filter((r) => (r.salespersonId != null ? r.salespersonId === actor.id : own.has(r.customerId)));
  }
  const ids = rows.map((r) => r.id);
  const lines = ids.length ? await tx.select().from(estimateLines).where(inArray(estimateLines.estimateId, ids)).orderBy(asc(estimateLines.position)) : [];
  return rows.map((r) => ({ ...r, lines: lines.filter((l) => l.estimateId === r.id) }));
}
