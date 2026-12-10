/**
 * Legacy CRM (v23, D1 JSON state blob) → PostgreSQL import (doc 09/10, roadmap slice 8b).
 *
 * 1. `prepareLegacy` (pure): back-fills missing document serials and Designing numbers exactly
 *    as legacy `migrateDocumentSerials` / `migrateDepartmentSerials` would, keeping the old
 *    reference in `previousReference` (T15, T16).
 * 2. `importLegacy`: inserts everything in one SERIALIZABLE transaction, preserving legacy ids
 *    (they come from one shared sequence, so they never collide), then advances every id
 *    sequence and the document counters. Ledger and audit triggers stay active, so a
 *    malformed reversal or edited invoice aborts the whole import.
 *
 * Users are imported without credentials: the owner signs in via CRM_OWNER_* bootstrap and
 * resets everyone else's password (legacy hosted identities are not portable).
 */
import { sql } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.js';
import * as t from '../db/schema.js';
import { financialYear } from '../domain/time.js';

type Row = Record<string, any>; // legacy records are loosely typed JSON
export interface LegacyState { [collection: string]: any }

const DOCUMENT_SERIES: Record<string, string> = {
  leads: 'LEAD', customers: 'CUST', estimates: 'EST', orders: 'ORD', receipts: 'PAY',
  invoices: 'INV', dispatches: 'DSP', leaves: 'LV', reports: 'RPT', callRequests: 'CALL',
};
export const COLLECTIONS = ['users', 'leads', 'customers', 'estimates', 'orders', 'receipts', 'invoices', 'allocations', 'products', 'packaging',
  'prices', 'activities', 'leaves', 'reports', 'dispatches', 'notifications', 'audit', 'callRequests', 'stock'] as const;

function nextSerial(state: LegacyState, prefix: string, time: number) {
  const counters = (state.documentCounters ??= {}) as Record<string, number>;
  const key = prefix + '/' + financialYear(time);
  counters[key] = (counters[key] ?? 0) + 1;
  return (prefix === 'INV' ? '' : 'PR/') + key + '/' + String(counters[key]).padStart(4, '0');
}
const recordNumber = (row: Row) => row.serial ?? '#' + row.id;
const estimateNumber = (row: Row) => row.serial ?? 'PR/' + financialYear(Date.parse(row.at)) + '/' + row.id;

/** Validate the shape and return a deep copy with serials back-filled. Never mutates the input. */
export function prepareLegacy(input: unknown, now: number): LegacyState {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Legacy export must be a JSON object');
  const state = structuredClone(input) as LegacyState;
  for (const name of COLLECTIONS) {
    state[name] ??= [];
    if (!Array.isArray(state[name])) throw new Error('Legacy collection "' + name + '" must be an array');
    for (const row of state[name]) if (!row || !Number.isInteger(row.id) || row.id <= 0) throw new Error('Every ' + name + ' row needs a positive integer id');
  }
  if (!state.users.some((u: Row) => u.role === 'Admin')) throw new Error('Legacy export has no Admin user');

  // Counters must never fall behind serials already issued (defends against a hand-edited export).
  const counters = (state.documentCounters ??= {}) as Record<string, number>;
  for (const table of [...Object.keys(DOCUMENT_SERIES), 'orders']) {
    for (const row of state[table] as Row[]) {
      for (const serial of [row.serial, table === 'orders' ? row.designSerial : null]) {
        const m = typeof serial === 'string' ? /^(?:PR\/)?([A-Z]+)\/(\d{2}-\d{2})\/(\d+)$/.exec(serial) : null;
        if (m) counters[m[1] + '/' + m[2]] = Math.max(counters[m[1] + '/' + m[2]] ?? 0, Number(m[3]));
      }
    }
  }
  if (!state.documentSerialsInitialized) {
    const firstEstimate = new Map<number, string>();
    for (const e of state.estimates) {
      const present = firstEstimate.get(e.customer);
      if (!present || e.at < present) firstEstimate.set(e.customer, e.at);
    }
    for (const [table, prefix] of Object.entries(DOCUMENT_SERIES)) {
      const missing = (state[table] as Row[]).filter((r) => !r.serial).sort((a, b) => a.id - b.id);
      for (const row of missing) {
        const ts = Date.parse(row.created ?? row.at ?? row.date ?? (table === 'customers' ? firstEstimate.get(row.id) : undefined));
        row.previousReference = table === 'estimates' && row.status === 'Final' ? estimateNumber(row) : recordNumber(row);
        row.serial = nextSerial(state, prefix, Number.isFinite(ts) ? ts : now);
      }
    }
    state.documentSerialsInitialized = true;
  }
  if (!state.departmentSerialsInitialized) {
    const confirmed = new Map<number, string>((state.audit as Row[]).filter((r) => r.event === 'order.confirm').map((r) => [r.target, r.at]));
    for (const order of (state.orders as Row[]).filter((r) => r.status !== 'Provisional').sort((a, b) => a.id - b.id)) {
      order.designSerial ??= nextSerial(state, 'DSG', Date.parse(confirmed.get(order.id) ?? order.at));
    }
    state.departmentSerialsInitialized = true;
  }
  return state;
}

// ------------------------------------------------------------------ import

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : v == null ? fallback : String(v));
const opt = (v: unknown) => (v == null || v === '' ? null : str(v));
const id = (v: unknown) => (v == null || v === '' ? null : Number(v));
const when = (v: unknown, fallback: number) => {
  const ms = typeof v === 'number' ? v : Date.parse(str(v));
  return new Date(Number.isFinite(ms) ? ms : fallback);
};
const line = (l: Row, position: number) => ({
  position, productId: Number(l.product), productName: str(l.productName), bottleId: id(l.bottle), bottleName: opt(l.bottleName),
  boxId: id(l.box), boxName: opt(l.boxName), hsn: str(l.hsn), unit: str(l.unit), quantity: Number(l.quantity), rate: Number(l.rate),
  discount: Number(l.discount ?? 0), base: Number(l.base), tax: Number(l.tax ?? 0), taxBps: Number(l.taxBps ?? 0), total: Number(l.total), description: str(l.description),
});
/** Insert in batches to stay under PostgreSQL's parameter limit. */
async function insertAll(tx: Tx, table: any, rows: Row[], onConflictNothing = false) {
  for (let i = 0; i < rows.length; i += 500) {
    const q = tx.insert(table).values(rows.slice(i, i + 500));
    await (onConflictNothing ? q.onConflictDoNothing() : q);
  }
}

const SEQUENCED = ['users', 'customers', 'customer_contacts', 'customer_addresses', 'leads', 'activities', 'call_requests', 'packaging', 'products',
  'prices', 'stock', 'estimates', 'estimate_lines', 'orders', 'invoices', 'invoice_lines', 'receipts', 'allocations', 'dispatches', 'dispatch_remarks',
  'leaves', 'reports', 'notifications', 'audit', 'lead_stages'];

export interface ImportSummary { counts: Record<string, number>; warnings: string[] }

export interface ImportOptions {
  /** Cutover date (YYYY-MM-DD): daily-report gating starts here for imported Sales users instead of their legacy start. */
  reportsFrom?: string;
}

export async function importLegacy(db: Db, input: unknown, now = Date.now(), options: ImportOptions = {}): Promise<ImportSummary> {
  if (options.reportsFrom !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(options.reportsFrom)) throw new Error('reportsFrom must be YYYY-MM-DD');
  const s = prepareLegacy(input, now);
  const warnings: string[] = [];
  const userIds = new Set((s.users as Row[]).map((u) => u.id));
  const knownUser = (v: unknown) => { const n = id(v); if (n != null && !userIds.has(n)) { warnings.push('Unknown user #' + n + ' dropped'); return null; } return n; };

  await db.transaction(async (tx) => {
    const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int as n from users`)).rows as [{ n: number }];
    if (n > 0) throw new Error('Target database already has users; import only into a fresh database');

    await insertAll(tx, t.users, (s.users as Row[]).map((u) => ({
      id: u.id, name: str(u.name, u.email), email: str(u.email).toLowerCase(), role: u.role, active: u.active !== false,
      reportFrom: options.reportsFrom && u.role === 'Sales' ? options.reportsFrom : opt(u.reportFrom),
    })));
    if (Array.isArray(s.stages) && s.stages.length) {
      await tx.delete(t.leadStages);
      await insertAll(tx, t.leadStages, (s.stages as string[]).map((label, position) => ({ label: str(label), position })));
    }
    if (s.cursor) await tx.insert(t.settings).values({ key: 'assignmentCursor', value: Number(s.cursor) })
      .onConflictDoUpdate({ target: t.settings.key, set: { value: Number(s.cursor) } });

    await insertAll(tx, t.packaging, (s.packaging as Row[]).map((p) => ({ id: p.id, name: str(p.name), kind: p.kind })));
    await insertAll(tx, t.products, (s.products as Row[]).map((p) => ({
      id: p.id, name: str(p.name), status: p.status ?? 'Approved', category: opt(p.category), packingSize: id(p.packingSize), strengthMg: id(p.strengthMg),
      bottleId: id(p.bottle), boxId: id(p.box), boxType: opt(p.boxType), reason: str(p.reason),
    })));
    await insertAll(tx, t.prices, (s.prices as Row[]).map((p) => ({
      id: p.id, productId: Number(p.product), bottleId: id(p.bottle), boxId: id(p.box), fromQty: Number(p.from), floor: Number(p.floor), suggested: p.suggested == null ? null : Number(p.suggested),
    })));
    await insertAll(tx, t.stock, (s.stock as Row[]).map((r) => ({ id: r.id, name: str(r.name), unit: str(r.unit), available: Number(r.available ?? 0) })));

    const customers = s.customers as Row[];
    await insertAll(tx, t.customers, customers.map((c) => ({
      id: c.id, serial: c.serial, previousReference: opt(c.previousReference), name: str(c.name), phone: str(c.phone), email: str(c.email),
      ownerId: knownUser(c.owner), billing: str(c.billing), gstin: str(c.gstin).toUpperCase(), createdAt: when(c.at, now),
    })));
    await insertAll(tx, t.customerContacts, customers.flatMap((c) => (c.contacts ?? []).map((k: Row) => ({
      id: k.id, customerId: c.id, name: str(k.name), phone: str(k.phone), active: k.active !== false, createdAt: when(c.at, now),
    }))));
    await insertAll(tx, t.customerAddresses, customers.flatMap((c) => (c.addresses ?? []).map((a: unknown) => ({ customerId: c.id, address: str(a), createdAt: when(c.at, now) }))));

    await insertAll(tx, t.leads, (s.leads as Row[]).map((l) => ({
      id: l.id, serial: l.serial, previousReference: opt(l.previousReference), name: str(l.name), customerName: str(l.customerName), companyName: str(l.companyName),
      phone: opt(l.phone), email: str(l.email), source: str(l.source, 'Manual'), externalId: opt(l.externalId), ownerId: knownUser(l.owner),
      stage: str(l.stage, s.stages?.[0] ?? 'New Lead'), activityAt: when(l.activityAt, now), followup: l.followup ? when(l.followup, now) : null,
      customerId: id(l.customer), converted: Boolean(l.converted), recalled: Boolean(l.recalled), recallReason: opt(l.recallReason),
      productRequirement: str(l.productRequirement), needsProductRequirement: Boolean(l.needsProductRequirement), enquiry: l.enquiry ?? null, createdAt: when(l.created ?? l.at, now),
    })));
    await insertAll(tx, t.activities, (s.activities as Row[]).map((a) => ({ id: a.id, leadId: Number(a.lead), userId: Number(a.user), kind: str(a.kind), remark: str(a.remark), createdAt: when(a.at, now) })));
    await insertAll(tx, t.callRequests, (s.callRequests as Row[]).map((c) => ({
      id: c.id, serial: c.serial, leadId: Number(c.lead), userId: Number(c.user), createdAt: when(c.at, now), completedAt: c.completed ? when(c.completed, now) : null,
    })));

    const estimates = s.estimates as Row[];
    await insertAll(tx, t.estimates, estimates.map((e) => ({
      id: e.id, serial: e.serial, previousReference: opt(e.previousReference), customerId: Number(e.customer), salespersonId: knownUser(e.salesperson),
      status: e.status === 'Final' ? 'Final' : 'Draft', total: Number(e.total), details: e.details ?? {}, createdAt: when(e.at, now), updatedAt: when(e.at, now),
    })));
    await insertAll(tx, t.estimateLines, estimates.flatMap((e) => (e.lines ?? []).map((l: Row, i: number) => ({ ...line(l, i), estimateId: e.id }))));

    await insertAll(tx, t.orders, (s.orders as Row[]).map((o) => ({
      id: o.id, serial: o.serial, previousReference: opt(o.previousReference), estimateId: Number(o.estimate), customerId: Number(o.customer),
      salespersonId: knownUser(o.salesperson), total: Number(o.total), status: o.status ?? 'Provisional', production: o.production ?? 'Waiting',
      design: o.design ?? 'Waiting', designSerial: opt(o.designSerial), startApproval: o.startApproval ?? null, holdReason: str(o.holdReason), createdAt: when(o.at, now),
    })));
    const invoices = s.invoices as Row[];
    await insertAll(tx, t.invoices, invoices.map((i) => ({
      id: i.id, serial: i.serial, previousReference: opt(i.previousReference), orderId: id(i.order), customerId: Number(i.customer),
      salespersonId: knownUser(i.salesperson), total: Number(i.total), details: i.details ?? {}, createdAt: when(i.at, now),
    })));
    await insertAll(tx, t.invoiceLines, invoices.flatMap((i) => (i.lines ?? []).map((l: Row, k: number) => ({ ...line(l, k), invoiceId: i.id }))));

    await insertAll(tx, t.receipts, (s.receipts as Row[]).map((r) => ({
      id: r.id, serial: r.serial, previousReference: opt(r.previousReference), customerId: Number(r.customer), orderId: id(r.order), amount: Number(r.amount),
      reference: str(r.reference), mode: str(r.mode), date: str(r.date, new Date(when(r.at, now)).toISOString().slice(0, 10)), remark: str(r.remark),
      status: r.status ?? 'Pending', recordedBy: Number(r.by), reviewerId: knownUser(r.reviewer), reviewAt: r.reviewAt ? when(r.reviewAt, now) : null,
      reviewReason: opt(r.reviewReason), reversalReason: opt(r.reversalReason), createdAt: when(r.at, now),
    })));
    const allocations = [...(s.allocations as Row[])].sort((a, b) => a.id - b.id);
    for (const a of allocations) {
      // One row at a time so the reversal trigger sees the original first.
      await tx.insert(t.allocations).values({ id: a.id, receiptId: Number(a.receipt), invoiceId: id(a.invoice), orderId: id(a.order), amount: Number(a.amount),
        reversalOf: id(a.reversalOf), createdAt: when(a.at, now) });
    }

    const dispatches = s.dispatches as Row[];
    await insertAll(tx, t.dispatches, dispatches.map((d) => ({
      id: d.id, serial: d.serial, previousReference: opt(d.previousReference), orderId: Number(d.order), courier: str(d.courier), awb: str(d.awb),
      date: str(d.date, new Date(when(d.at, now)).toISOString().slice(0, 10)), override: opt(d.override), createdAt: when(d.at, now),
    })));
    await insertAll(tx, t.dispatchRemarks, dispatches.flatMap((d) => (d.remarks ?? []).map((r: Row) => ({
      dispatchId: d.id, userId: Number(r.by), remark: str(r.remark), createdAt: when(r.at, now),
    }))));
    await insertAll(tx, t.leaves, (s.leaves as Row[]).map((l) => ({
      id: l.id, serial: l.serial, previousReference: opt(l.previousReference), userId: Number(l.user), start: str(l.start), end: str(l.end),
      status: l.status ?? 'Pending', reason: str(l.reason), createdAt: when(l.at, now),
    })));
    await insertAll(tx, t.reports, (s.reports as Row[]).map((r) => ({
      id: r.id, serial: r.serial, previousReference: opt(r.previousReference), userId: Number(r.user), date: str(r.date), summary: str(r.summary),
      pending: str(r.pending), counts: r.counts ?? {}, createdAt: when(r.at, now),
    })));
    await insertAll(tx, t.notifications, (s.notifications as Row[]).map((r) => ({ id: r.id, userId: Number(r.user), key: str(r.key), text: str(r.text), createdAt: when(r.at, now) })), true);
    await insertAll(tx, t.audit, (s.audit as Row[]).map((r) => ({
      id: r.id, actorId: knownUser(r.actor), event: str(r.event), target: Number.isInteger(Number(r.target)) && r.target != null ? Number(r.target) : null,
      detail: str(r.detail), createdAt: when(r.at, now),
    })));
    await tx.insert(t.audit).values({ actorId: null, event: 'legacy.import', target: null, detail: JSON.stringify({ sequence: s.sequence ?? null }), createdAt: new Date(now) });

    // Document counters continue after the highest legacy value per series and FY.
    for (const [key, value] of Object.entries((s.documentCounters ?? {}) as Record<string, number>)) {
      const [series, fiscalYear] = key.split('/') as [string, string];
      await tx.insert(t.documentCounters).values({ series, fiscalYear, value: Number(value) })
        .onConflictDoUpdate({ target: [t.documentCounters.series, t.documentCounters.fiscalYear], set: { value: Number(value) } });
    }
    for (const table of SEQUENCED) {
      await tx.execute(sql.raw(`select setval(pg_get_serial_sequence('${table}', 'id'), coalesce((select max(id) from ${table}), 0) + 1, false)`));
    }
  }, { isolationLevel: 'serializable' });

  const counts = Object.fromEntries(COLLECTIONS.map((c) => [c, (s[c] as Row[]).length]));
  return { counts, warnings: [...new Set(warnings)] };
}
