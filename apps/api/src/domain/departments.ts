/**
 * Designing (M08) and Production (M09) queues: stage machines and the privacy-safe
 * projections each department receives (doc 08 `design.update` / `production.update`,
 * doc 12 `view`). Departments never see contact details, prices or payment data.
 */
import { asc, desc, eq, inArray, ne } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { dispatches, estimateLines, orders } from '../db/schema.js';
import { allow, writeAudit, type Ctx } from './context.js';
import { requireThat } from './errors.js';
import { advance } from './ledger.js';
import { orderFor, partyForOrder, stageNotice } from './orders.js';
import type { Actor } from './roles.js';
import { clean, required } from './text.js';

type Order = typeof orders.$inferSelect;
export type ProductionStage = Order['production'];
export type DesignStage = Order['design'];

/** Allowed production moves (doc 08). Waiting → Approved is `production.approve`. */
export const PRODUCTION_TRANSITIONS: Partial<Record<ProductionStage, ProductionStage[]>> = {
  Approved: ['In Progress', 'Hold'],
  'In Progress': ['Complete', 'Hold'],
  Hold: ['In Progress'],
};

/** Design advances one step at a time (doc 08). */
export const DESIGN_TRANSITIONS: Partial<Record<DesignStage, DesignStage>> = {
  Waiting: 'Design Complete',
  'Design Complete': 'Label Mailed',
  'Label Mailed': 'Label Received',
};

const startApprovalOverride = (order: Order) =>
  Boolean((order.startApproval as { override?: string | null } | null)?.override);

export async function updateProduction({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Production');
  const order = await orderFor(tx, actor, data.id);
  const stage = data.stage as ProductionStage;
  requireThat(order.status !== 'Provisional' && PRODUCTION_TRANSITIONS[order.production]?.includes(stage), 'Invalid production transition');
  // Starting (or resuming) work re-checks the 50% advance unless Admin overrode the start (BR-07).
  if (stage === 'In Progress') {
    requireThat(startApprovalOverride(order) || (await advance(tx, order.id)) * 2 >= order.total, 'Production advance is below 50%');
  }
  const detail = stage === 'Hold' ? required(data.reason, 'Hold reason').slice(0, 500) : '';
  await tx.update(orders).set({ production: stage, holdReason: detail }).where(eq(orders.id, order.id));
  await stageNotice(tx, order, now, 'Production ' + stage + ' · ' + order.serial);
  await writeAudit(tx, actor, 'production.update', order.id, now, JSON.stringify({ from: order.production, to: stage, ...(detail ? { reason: detail } : {}) }));
  return { id: order.id };
}

export async function updateDesign({ tx, actor, now }: Ctx, data: Record<string, unknown>) {
  allow(actor, 'Admin', 'Designing');
  const order = await orderFor(tx, actor, data.id);
  const stage = data.stage as DesignStage;
  requireThat(order.status !== 'Provisional' && DESIGN_TRANSITIONS[order.design] === stage, 'Invalid design transition');
  const remark = clean(data.remark).slice(0, 500);
  await tx.update(orders).set({ design: stage }).where(eq(orders.id, order.id));
  await stageNotice(tx, order, now, stage + ' · ' + (order.designSerial ?? order.serial));
  await writeAudit(tx, actor, 'design.update', order.id, now, JSON.stringify({ from: order.design, to: stage, ...(remark ? { remark } : {}) }));
  return { id: order.id };
}

type Line = { productName: string; bottleName: string | null; boxName: string | null; quantity: number; description: string };

async function linesByEstimate(tx: Tx, estimateIds: number[]) {
  const map = new Map<number, Line[]>();
  if (!estimateIds.length) return map;
  const rows = await tx.select().from(estimateLines).where(inArray(estimateLines.estimateId, estimateIds))
    .orderBy(asc(estimateLines.estimateId), asc(estimateLines.position));
  for (const r of rows) {
    const list = map.get(r.estimateId) ?? [];
    list.push({ productName: r.productName, bottleName: r.bottleName, boxName: r.boxName, quantity: r.quantity, description: r.description });
    map.set(r.estimateId, list);
  }
  return map;
}

/**
 * Department projection (doc 12). Designing: job number, safe party fields, item names and
 * quantities, design stage. Production: client and Sales names, full line instructions,
 * production stage and hold reason. Neither receives prices, totals, payments or contacts.
 */
export async function departmentView(tx: Tx, actor: Actor) {
  const rows = await tx.select().from(orders).where(ne(orders.status, 'Provisional')).orderBy(desc(orders.id));
  const lines = await linesByEstimate(tx, rows.map((r) => r.estimateId));
  const designing = actor.role === 'Designing';
  const out = [];
  for (const row of rows) {
    const items = (lines.get(row.estimateId) ?? []).map(({ description, ...rest }) => (designing ? rest : { ...rest, description }));
    const party = await partyForOrder(tx, row);
    out.push(designing
      ? { id: row.id, serial: row.serial, items, party, design: row.design, designSerial: row.designSerial }
      : { id: row.id, serial: row.serial, items, clientName: party.name, salespersonName: party.salespersonName, production: row.production, holdReason: row.holdReason });
  }
  return out;
}

/** Item lines for every non-provisional order (Admin's department screens). */
export async function adminOrderItems(tx: Tx, rows: { id: number; estimateId: number; status: string }[]) {
  const active = rows.filter((r) => r.status !== 'Provisional');
  const lines = await linesByEstimate(tx, active.map((r) => r.estimateId));
  return new Map(active.map((r) => [r.id, lines.get(r.estimateId) ?? []]));
}

/**
 * Dispatch department projection (doc 12): invoiced and later orders with safe party
 * fields and a readiness flag; dispatch rows without remarks.
 */
export async function dispatchDeskView(tx: Tx) {
  const rows = await tx.select().from(orders).where(inArray(orders.status, ['Invoiced', 'Dispatched', 'Delivered'])).orderBy(desc(orders.id));
  const out = [];
  for (const row of rows) {
    out.push({ id: row.id, serial: row.serial, status: row.status, party: await partyForOrder(tx, row),
      ready: row.status === 'Invoiced' && (await advance(tx, row.id)) >= row.total });
  }
  const ids = out.map((o) => o.id);
  const dispatchRows = ids.length
    ? await tx.select({ id: dispatches.id, serial: dispatches.serial, orderId: dispatches.orderId, courier: dispatches.courier, awb: dispatches.awb, date: dispatches.date })
      .from(dispatches).where(inArray(dispatches.orderId, ids)).orderBy(desc(dispatches.id))
    : [];
  return { orders: out, dispatches: dispatchRows };
}
