/**
 * Admin exports (doc 11 `POST /api/export`): finalized estimate PDF, invoice PDF with the
 * current balance, or the workspace JSON projection. Every export is audited.
 */
import { asc, eq } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { estimateLines, estimates, invoiceLines, invoices, orders } from '../db/schema.js';
import { renderDocument, type PdfParty } from '../pdf/document.js';
import { getCompany } from './company.js';
import { allow, writeAudit } from './context.js';
import { findCustomer } from './documents.js';
import { requireThat } from './errors.js';
import { gstLocation, validGstin } from './gst.js';
import { invoiceDue } from './ledger.js';
import type { Actor } from './roles.js';
import { view } from './view.js';

export interface ExportFile { filename: string; contentType: string; body: Buffer | string }

/** Snapshot details, falling back to the customer record for legacy documents missing fields (doc 10). */
async function partyFor(tx: Tx, customerId: number, details: Record<string, string | undefined>) {
  const customer = await findCustomer(tx, customerId);
  const gstin = validGstin(details.gstin || customer.gstin);
  const pos = gstLocation(details.placeOfSupply, gstin);
  const party: PdfParty = {
    name: details.buyerName || customer.name, billing: details.billing || customer.billing, shipping: details.shipping ?? '',
    gstin, placeOfSupply: pos.label, contact: details.contact ?? '',
  };
  return { party, posCode: pos.code };
}

const fileSafe = (serial: string) => serial.replace(/[^A-Za-z0-9-]+/g, '-');

export async function exportEstimate(tx: Tx, actor: Actor, id: unknown, now: number, compress = true): Promise<ExportFile> {
  allow(actor, 'Admin');
  const [estimate] = await tx.select().from(estimates).where(eq(estimates.id, Number(id)));
  requireThat(estimate, 'Record unavailable', 404);
  requireThat(estimate.status === 'Final', 'Finalize the estimate first');
  const lines = await tx.select().from(estimateLines).where(eq(estimateLines.estimateId, estimate.id)).orderBy(asc(estimateLines.position));
  const details = estimate.details as Record<string, string | undefined>;
  const { party, posCode } = await partyFor(tx, estimate.customerId, details);
  const body = await renderDocument({ kind: 'estimate', serial: estimate.serial, date: estimate.createdAt, company: await getCompany(tx),
    party, posCode, lines, total: estimate.total, terms: details.terms }, { compress });
  await writeAudit(tx, actor, 'export.quotation', estimate.id, now);
  return { filename: 'estimate-' + fileSafe(estimate.serial) + '.pdf', contentType: 'application/pdf', body };
}

export async function exportInvoice(tx: Tx, actor: Actor, id: unknown, now: number, compress = true): Promise<ExportFile> {
  allow(actor, 'Admin');
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, Number(id)));
  requireThat(invoice, 'Record unavailable', 404);
  const lines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoice.id)).orderBy(asc(invoiceLines.position));
  const { party, posCode } = await partyFor(tx, invoice.customerId, invoice.details as Record<string, string | undefined>);
  const [order] = invoice.orderId ? await tx.select({ serial: orders.serial }).from(orders).where(eq(orders.id, invoice.orderId)) : [];
  const body = await renderDocument({ kind: 'invoice', serial: invoice.serial, date: invoice.createdAt, company: await getCompany(tx),
    party, posCode, lines, total: invoice.total, due: await invoiceDue(tx, invoice), orderReference: order?.serial ?? null }, { compress });
  await writeAudit(tx, actor, 'export.invoice', invoice.id, now);
  return { filename: 'invoice-' + fileSafe(invoice.serial) + '.pdf', contentType: 'application/pdf', body };
}

export async function exportWorkspace(tx: Tx, actor: Actor, now: number): Promise<ExportFile> {
  allow(actor, 'Admin');
  await writeAudit(tx, actor, 'export.workspace', null, now);
  const body = JSON.stringify({ exportedAt: new Date(now).toISOString(), ...(await view(tx, actor, now)) });
  return { filename: 'crm-workspace.json', contentType: 'application/json; charset=utf-8', body };
}

export async function runExport(tx: Tx, actor: Actor, input: Record<string, unknown>, now: number) {
  if (input.estimate) return exportEstimate(tx, actor, input.estimate, now);
  if (input.invoice) return exportInvoice(tx, actor, input.invoice, now);
  return exportWorkspace(tx, actor, now);
}
