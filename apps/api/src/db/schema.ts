/**
 * Normalized PostgreSQL schema for the P R Herbal CRM.
 *
 * Derived from docs 09 (architecture/ERD) and 10 (data dictionary).
 * Conventions:
 *  - Money is stored as integer paise in BIGINT columns (mode: 'number' — all values
 *    are bounded far below 2^53 by validation in domain/money.ts).
 *  - Timestamps are timestamptz (UTC). Business dates (payment date, leave, reports)
 *    are DATE values on the Asia/Kolkata calendar.
 *  - Every human-facing document carries an immutable `serial` (per type + Indian FY)
 *    and optional `previous_reference` for migrated legacy numbers.
 *  - Ledger (allocations) and audit are append-only (enforced by triggers in the
 *    hand-written migration 0001_invariants.sql).
 */
import { sql } from 'drizzle-orm';
import {
  bigint, boolean, check, date, index, integer, jsonb, pgEnum, pgTable, primaryKey,
  serial, text, timestamp, unique, uniqueIndex, bigserial,
} from 'drizzle-orm/pg-core';

const money = (name: string) => bigint(name, { mode: 'number' });
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const roleEnum = pgEnum('role', ['Admin', 'Sales', 'Accounts', 'Designing', 'Production', 'Dispatch']);
export const estimateStatus = pgEnum('estimate_status', ['Draft', 'Final']);
export const productStatus = pgEnum('product_status', ['Pending', 'Approved', 'Rejected']);
export const orderStatus = pgEnum('order_status', ['Provisional', 'Confirmed', 'Invoiced', 'Dispatched', 'Delivered']);
export const designStage = pgEnum('design_stage', ['Waiting', 'Design Complete', 'Label Mailed', 'Label Received']);
export const productionStage = pgEnum('production_stage', ['Waiting', 'Approved', 'In Progress', 'Hold', 'Complete']);
export const receiptStatus = pgEnum('receipt_status', ['Pending', 'Verified', 'Rejected', 'Reversed']);
export const leaveStatus = pgEnum('leave_status', ['Pending', 'Approved', 'Rejected']);
export const packagingKind = pgEnum('packaging_kind', ['Bottle', 'Box']);

// ---------------------------------------------------------------- identity

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  role: roleEnum('role').notNull(),
  active: boolean('active').notNull().default(true),
  passwordHash: text('password_hash'),
  oidcSubject: text('oidc_subject'),
  reportFrom: date('report_from', { mode: 'string' }),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('users_email_uq').on(sql`lower(${t.email})`),
  uniqueIndex('users_oidc_uq').on(t.oidcSubject),
]);

export const sessions = pgTable('sessions', {
  /** SHA-256 of the opaque session token; the raw token only lives in the cookie. */
  id: text('id').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  csrf: text('csrf').notNull(),
  createdAt: createdAt(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  ip: text('ip'),
  userAgent: text('user_agent'),
}, (t) => [index('sessions_user_idx').on(t.userId)]);

// ---------------------------------------------------------------- configuration

export const documentCounters = pgTable('document_counters', {
  series: text('series').notNull(),
  fiscalYear: text('fiscal_year').notNull(),
  value: integer('value').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.series, t.fiscalYear] })]);

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
});

export const leadStages = pgTable('lead_stages', {
  id: serial('id').primaryKey(),
  label: text('label').notNull().unique(),
  position: integer('position').notNull(),
});

// ---------------------------------------------------------------- parties

export const customers = pgTable('customers', {
  id: serial('id').primaryKey(),
  serial: text('serial').notNull().unique(),
  previousReference: text('previous_reference'),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull().default(''),
  ownerId: integer('owner_id').references(() => users.id, { onDelete: 'restrict' }),
  billing: text('billing').notNull().default(''),
  gstin: text('gstin').notNull().default(''),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('customers_phone_uq').on(t.phone),
  index('customers_owner_idx').on(t.ownerId),
]);

export const customerContacts = pgTable('customer_contacts', {
  id: serial('id').primaryKey(),
  customerId: integer('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index('contacts_customer_idx').on(t.customerId)]);

export const customerAddresses = pgTable('customer_addresses', {
  id: serial('id').primaryKey(),
  customerId: integer('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  address: text('address').notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('addresses_customer_address_uq').on(t.customerId, t.address)]);

export const leads = pgTable('leads', {
  id: serial('id').primaryKey(),
  serial: text('serial').notNull().unique(),
  previousReference: text('previous_reference'),
  name: text('name').notNull(),
  customerName: text('customer_name').notNull().default(''),
  companyName: text('company_name').notNull().default(''),
  phone: text('phone'),
  email: text('email').notNull().default(''),
  source: text('source').notNull().default('Manual'),
  externalId: text('external_id'),
  ownerId: integer('owner_id').references(() => users.id, { onDelete: 'restrict' }),
  stage: text('stage').notNull(),
  /** Last qualifying activity — drives 25/30-day inactivity (BR-03). */
  activityAt: timestamp('activity_at', { withTimezone: true }).notNull(),
  followup: timestamp('followup', { withTimezone: true }),
  customerId: integer('customer_id').references(() => customers.id, { onDelete: 'restrict' }),
  converted: boolean('converted').notNull().default(false),
  recalled: boolean('recalled').notNull().default(false),
  recallReason: text('recall_reason'),
  productRequirement: text('product_requirement').notNull().default(''),
  needsProductRequirement: boolean('needs_product_requirement').notNull().default(false),
  enquiry: jsonb('enquiry'),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('leads_external_uq').on(t.externalId).where(sql`${t.externalId} is not null and ${t.externalId} <> ''`),
  index('leads_owner_idx').on(t.ownerId, t.recalled),
  index('leads_phone_idx').on(t.phone),
  index('leads_followup_idx').on(t.followup),
]);

export const activities = pgTable('activities', {
  id: serial('id').primaryKey(),
  leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'restrict' }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  kind: text('kind').notNull(),
  remark: text('remark').notNull().default(''),
  createdAt: createdAt(),
}, (t) => [index('activities_lead_idx').on(t.leadId)]);

export const callRequests = pgTable('call_requests', {
  id: serial('id').primaryKey(),
  serial: text('serial').notNull().unique(),
  leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'restrict' }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
});

// ---------------------------------------------------------------- masters

export const packaging = pgTable('packaging', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  kind: packagingKind('kind').notNull(),
});

export const products = pgTable('products', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  status: productStatus('status').notNull(),
  category: text('category'),
  packingSize: integer('packing_size'),
  strengthMg: integer('strength_mg'),
  bottleId: integer('bottle_id').references(() => packaging.id, { onDelete: 'restrict' }),
  boxId: integer('box_id').references(() => packaging.id, { onDelete: 'restrict' }),
  boxType: text('box_type'),
  reason: text('reason').notNull().default(''),
  createdAt: createdAt(),
});

export const prices = pgTable('prices', {
  id: serial('id').primaryKey(),
  productId: integer('product_id').notNull().references(() => products.id, { onDelete: 'restrict' }),
  bottleId: integer('bottle_id').references(() => packaging.id, { onDelete: 'restrict' }),
  boxId: integer('box_id').references(() => packaging.id, { onDelete: 'restrict' }),
  fromQty: integer('from_qty').notNull(),
  floor: money('floor').notNull(),
  suggested: money('suggested'),
}, (t) => [
  unique('prices_tier_uq').on(t.productId, t.bottleId, t.boxId, t.fromQty).nullsNotDistinct(),
  check('prices_from_positive', sql`${t.fromQty} > 0`),
  check('prices_floor_nonneg', sql`${t.floor} >= 0`),
]);

export const stock = pgTable('stock', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  unit: text('unit').notNull(),
  /** Hundredths of the unit. */
  available: bigint('available', { mode: 'number' }).notNull(),
}, (t) => [uniqueIndex('stock_name_unit_uq').on(sql`lower(${t.name})`, t.unit)]);

// ---------------------------------------------------------------- documents

const lineColumns = {
  id: serial('id').primaryKey(),
  position: integer('position').notNull(),
  productId: integer('product_id').notNull().references(() => products.id, { onDelete: 'restrict' }),
  productName: text('product_name').notNull(),
  bottleId: integer('bottle_id'),
  bottleName: text('bottle_name'),
  boxId: integer('box_id'),
  boxName: text('box_name'),
  hsn: text('hsn').notNull().default(''),
  unit: text('unit').notNull().default(''),
  quantity: integer('quantity').notNull(),
  rate: money('rate').notNull(),
  discount: money('discount').notNull(),
  base: money('base').notNull(),
  tax: money('tax').notNull(),
  taxBps: integer('tax_bps').notNull(),
  total: money('total').notNull(),
  description: text('description').notNull().default(''),
};

export const estimates = pgTable('estimates', {
  id: serial('id').primaryKey(),
  serial: text('serial').notNull().unique(),
  previousReference: text('previous_reference'),
  customerId: integer('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  salespersonId: integer('salesperson_id').references(() => users.id, { onDelete: 'restrict' }),
  status: estimateStatus('status').notNull(),
  total: money('total').notNull(),
  /** Snapshot: buyerName, billing, shipping, gstin, contact, placeOfSupply, terms. */
  details: jsonb('details').notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('estimates_customer_idx').on(t.customerId), index('estimates_salesperson_idx').on(t.salespersonId)]);

export const estimateLines = pgTable('estimate_lines', {
  ...lineColumns,
  estimateId: integer('estimate_id').notNull().references(() => estimates.id, { onDelete: 'cascade' }),
}, (t) => [index('estimate_lines_estimate_idx').on(t.estimateId)]);

export const orders = pgTable('orders', {
  id: serial('id').primaryKey(),
  serial: text('serial').notNull().unique(),
  previousReference: text('previous_reference'),
  estimateId: integer('estimate_id').notNull().references(() => estimates.id, { onDelete: 'restrict' }),
  customerId: integer('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  salespersonId: integer('salesperson_id').references(() => users.id, { onDelete: 'restrict' }),
  total: money('total').notNull(),
  status: orderStatus('status').notNull().default('Provisional'),
  production: productionStage('production').notNull().default('Waiting'),
  design: designStage('design').notNull().default('Waiting'),
  designSerial: text('design_serial'),
  startApproval: jsonb('start_approval'),
  holdReason: text('hold_reason').notNull().default(''),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('orders_estimate_uq').on(t.estimateId),
  uniqueIndex('orders_design_serial_uq').on(t.designSerial),
  index('orders_customer_idx').on(t.customerId),
  index('orders_status_idx').on(t.status),
]);

export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  serial: text('serial').notNull().unique(),
  previousReference: text('previous_reference'),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'restrict' }),
  customerId: integer('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  salespersonId: integer('salesperson_id').references(() => users.id, { onDelete: 'restrict' }),
  total: money('total').notNull(),
  details: jsonb('details').notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('invoices_order_uq').on(t.orderId).where(sql`${t.orderId} is not null`),
  index('invoices_customer_idx').on(t.customerId),
]);

export const invoiceLines = pgTable('invoice_lines', {
  ...lineColumns,
  invoiceId: integer('invoice_id').notNull().references(() => invoices.id, { onDelete: 'restrict' }),
}, (t) => [index('invoice_lines_invoice_idx').on(t.invoiceId)]);

// ---------------------------------------------------------------- money

export const receipts = pgTable('receipts', {
  id: serial('id').primaryKey(),
  serial: text('serial').notNull().unique(),
  previousReference: text('previous_reference'),
  customerId: integer('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'restrict' }),
  amount: money('amount').notNull(),
  reference: text('reference').notNull(),
  mode: text('mode').notNull(),
  date: date('date', { mode: 'string' }).notNull(),
  remark: text('remark').notNull().default(''),
  status: receiptStatus('status').notNull().default('Pending'),
  recordedBy: integer('recorded_by').notNull().references(() => users.id, { onDelete: 'restrict' }),
  reviewerId: integer('reviewer_id').references(() => users.id, { onDelete: 'restrict' }),
  reviewAt: timestamp('review_at', { withTimezone: true }),
  reviewReason: text('review_reason'),
  reversalReason: text('reversal_reason'),
  createdAt: createdAt(),
}, (t) => [
  index('receipts_customer_idx').on(t.customerId),
  check('receipts_amount_positive', sql`${t.amount} > 0`),
]);

/**
 * Signed, append-only ledger. invoice and order both null = unapplied customer credit.
 * Reversals insert negated rows pointing at the original via reversal_of.
 */
export const allocations = pgTable('allocations', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  receiptId: integer('receipt_id').notNull().references(() => receipts.id, { onDelete: 'restrict' }),
  invoiceId: integer('invoice_id').references(() => invoices.id, { onDelete: 'restrict' }),
  orderId: integer('order_id').references(() => orders.id, { onDelete: 'restrict' }),
  amount: money('amount').notNull(),
  reversalOf: bigint('reversal_of', { mode: 'number' }),
  createdAt: createdAt(),
}, (t) => [
  index('allocations_receipt_idx').on(t.receiptId),
  index('allocations_invoice_idx').on(t.invoiceId),
  index('allocations_order_idx').on(t.orderId),
  uniqueIndex('allocations_reversal_uq').on(t.reversalOf),
  check('allocations_nonzero', sql`${t.amount} <> 0`),
]);

// ---------------------------------------------------------------- fulfilment

export const dispatches = pgTable('dispatches', {
  id: serial('id').primaryKey(),
  serial: text('serial').notNull().unique(),
  previousReference: text('previous_reference'),
  orderId: integer('order_id').notNull().references(() => orders.id, { onDelete: 'restrict' }),
  courier: text('courier').notNull(),
  awb: text('awb').notNull(),
  date: date('date', { mode: 'string' }).notNull(),
  override: text('override'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('dispatches_order_uq').on(t.orderId)]);

export const dispatchRemarks = pgTable('dispatch_remarks', {
  id: serial('id').primaryKey(),
  dispatchId: integer('dispatch_id').notNull().references(() => dispatches.id, { onDelete: 'restrict' }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  remark: text('remark').notNull(),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------- people ops

export const leaves = pgTable('leaves', {
  id: serial('id').primaryKey(),
  serial: text('serial').notNull().unique(),
  previousReference: text('previous_reference'),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  start: date('start', { mode: 'string' }).notNull(),
  end: date('end', { mode: 'string' }).notNull(),
  status: leaveStatus('status').notNull(),
  reason: text('reason').notNull(),
  createdAt: createdAt(),
}, (t) => [
  index('leaves_user_idx').on(t.userId, t.status),
  check('leaves_range', sql`${t.start} <= ${t.end}`),
]);

export const reports = pgTable('reports', {
  id: serial('id').primaryKey(),
  serial: text('serial').notNull().unique(),
  previousReference: text('previous_reference'),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  date: date('date', { mode: 'string' }).notNull(),
  summary: text('summary').notNull(),
  pending: text('pending').notNull().default(''),
  counts: jsonb('counts').notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('reports_user_date_uq').on(t.userId, t.date)]);

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  key: text('key').notNull(),
  text: text('text').notNull(),
  createdAt: createdAt(),
  readAt: timestamp('read_at', { withTimezone: true }),
}, (t) => [uniqueIndex('notifications_user_key_uq').on(t.userId, t.key)]);

export const audit = pgTable('audit', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  actorId: integer('actor_id').references(() => users.id, { onDelete: 'restrict' }),
  event: text('event').notNull(),
  target: integer('target'),
  detail: text('detail').notNull().default(''),
  createdAt: createdAt(),
}, (t) => [
  index('audit_actor_time_idx').on(t.actorId, t.createdAt),
  index('audit_event_idx').on(t.event),
]);

/** Idempotency record for scheduled job runs (doc 15: persisted run keys). */
export const jobRuns = pgTable('job_runs', {
  key: text('key').primaryKey(),
  ranAt: createdAt(),
});
