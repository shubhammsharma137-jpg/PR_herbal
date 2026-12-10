import type { Ctx } from './context.js';
import { Rejection } from './errors.js';
import { createUser, resetPassword, toggleUser } from './users.js';
import { addCustomer, assignCustomer, customerAddress, customerContact } from './customers.js';
import { repeatEstimate, saveEstimate } from './estimates.js';
import { addPackaging, addProduct, configureProduct, reviewProduct, setPrice, setStock } from './masters.js';
import { applyCredit, approveProduction, confirmOrder, openOrder, recordPayment, reversePayment, reviewPayment } from './orders.js';
import { updateDesign, updateProduction } from './departments.js';
import { confirmDelivery, directInvoice, issueInvoice, recordDispatch, remarkDispatch } from './fulfilment.js';
import { markLeave, missingReport, requestLeave, reviewLeave, submitReport } from './people.js';
import { saveCompany } from './company.js';
import { addLead, assignLead, importLeads, logActivity, requestCall, saveStages, setProductRequirement } from './leads.js';

export type Command = (ctx: Ctx, data: Record<string, unknown>) => Promise<unknown>;

/**
 * Action catalogue (doc 08 / OpenAPI_Legacy.json). Each slice registers its actions here.
 * Every handler validates role and object scope itself — the UI is never trusted.
 */
export const commands: Record<string, Command> = {
  'user.create': createUser,
  'user.toggle': toggleUser,
  'user.resetPassword': resetPassword,
  'lead.add': addLead,
  'lead.import': importLeads,
  'lead.productRequirement': setProductRequirement,
  'lead.assign': assignLead,
  'lead.activity': logActivity,
  'call.request': requestCall,
  'stage.save': saveStages,
  'product.add': addProduct,
  'product.configure': configureProduct,
  'product.review': reviewProduct,
  'packaging.add': addPackaging,
  'price.set': setPrice,
  'stock.set': setStock,
  'customer.add': addCustomer,
  'customer.assign': assignCustomer,
  'customer.contact': customerContact,
  'customer.address': customerAddress,
  'estimate.save': saveEstimate,
  'estimate.repeat': repeatEstimate,
  'order.open': openOrder,
  'order.confirm': confirmOrder,
  'payment.record': recordPayment,
  'payment.review': reviewPayment,
  'payment.reverse': reversePayment,
  'payment.applyCredit': applyCredit,
  'production.approve': approveProduction,
  'production.update': updateProduction,
  'design.update': updateDesign,
  'invoice.issue': issueInvoice,
  'invoice.direct': directInvoice,
  'dispatch.record': recordDispatch,
  'dispatch.remark': remarkDispatch,
  'delivery.confirm': confirmDelivery,
  'report.submit': submitReport,
  'leave.request': requestLeave,
  'leave.mark': markLeave,
  'leave.review': reviewLeave,
  'company.save': saveCompany,
};

export async function runCommand(ctx: Ctx, action: unknown, data: unknown) {
  const handler = typeof action === 'string' && Object.hasOwn(commands, action) ? commands[action] : undefined;
  if (!handler) throw new Rejection('Unknown operation', 404);
  // T08: a Sales user with an outstanding daily report can only submit that report.
  if (action !== 'report.submit' && await missingReport(ctx.tx, ctx.actor, ctx.now)) throw new Rejection('Submit a missing daily report first', 423);
  const input = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : {};
  return handler(ctx, input);
}
