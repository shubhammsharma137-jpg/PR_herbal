/**
 * Role-by-role acceptance over HTTP (doc 18 recommended suite, doc 12 action matrix).
 * Every action in the catalogue is exercised by every role: roles outside the matrix must get
 * 403 "Access denied"; permitted roles must get past the role check (validation errors are fine).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/client.js';
import { commands } from '../src/domain/commands.js';
import { MODULES, ROLES, type Role } from '../src/domain/roles.js';
import { freshDb, makeUser, signIn, T0, testApp } from './helpers.js';

const A = 'Admin', S = 'Sales', AC = 'Accounts', D = 'Designing', P = 'Production';
/** doc 12 / doc 08: who may attempt each action. */
const MATRIX: Record<string, Role[]> = {
  'user.create': [A], 'user.toggle': [A], 'user.resetPassword': [A], 'company.save': [A],
  'lead.add': [A, S], 'lead.import': [A], 'lead.productRequirement': [A, S], 'lead.assign': [A], 'lead.activity': [A, S], 'call.request': [S], 'stage.save': [A],
  'product.add': [A, AC, S], 'product.configure': [A, AC], 'product.review': [A, AC], 'packaging.add': [A], 'price.set': [A, AC], 'stock.set': [A],
  'customer.add': [A, AC, S], 'customer.assign': [A], 'customer.contact': [A, S], 'customer.address': [A, S],
  'estimate.save': [A, S], 'estimate.repeat': [A, S],
  'order.open': [A, S], 'order.confirm': [A, S], 'production.approve': [A, S], 'production.update': [A, P], 'design.update': [A, D],
  'payment.record': [A, S], 'payment.review': [A, AC], 'payment.reverse': [A, AC], 'payment.applyCredit': [A, S],
  'invoice.issue': [A, AC], 'invoice.direct': [A, AC], 'dispatch.record': [A, AC], 'dispatch.remark': [A, S], 'delivery.confirm': [A, AC, S],
  'report.submit': [S], 'leave.request': [S], 'leave.mark': [A], 'leave.review': [A],
};

/** Projection keys each role receives from /api/state (doc 12), beyond the common identity block. */
const VIEW_KEYS: Record<Role, string[]> = {
  Admin: ['activities', 'audit', 'boxTypes', 'callRequests', 'company', 'customers', 'dispatches', 'estimates', 'invoices', 'leads', 'leaves', 'orders', 'packaging',
    'prices', 'productCategories', 'products', 'recalled', 'receipts', 'reports', 'salespeople', 'stages', 'stock', 'users'],
  Sales: ['activities', 'boxTypes', 'callRequests', 'customers', 'dispatches', 'documentCustomers', 'estimates', 'invoices', 'leads', 'leaves', 'orders', 'packaging',
    'prices', 'productCategories', 'products', 'recalled', 'receipts', 'reports', 'salespeople', 'stages'], // salespeople: only themselves
  Accounts: ['boxTypes', 'customers', 'dispatches', 'estimates', 'invoices', 'orders', 'packaging', 'prices', 'productCategories', 'products', 'receipts', 'salespeople'],
  Designing: ['orders'],
  Production: ['orders', 'stock'],
  Dispatch: ['dispatches', 'orders'],
};
const COMMON = ['csrf', 'gate', 'me', 'modules', 'mustChangePassword', 'notifications'];

let db: Db; let close: () => Promise<void>;
let app: Awaited<ReturnType<typeof testApp>>;
const clients = {} as Record<Role, Awaited<ReturnType<typeof signIn>>>;

beforeAll(async () => {
  ({ db, close } = await freshDb());
  app = await testApp(db, () => T0);
  for (const role of ROLES) clients[role] = await signIn(app, (await makeUser(db, role, role + ' Person')).email);
});
afterAll(async () => { await app.close(); await close(); });

describe('action matrix', () => {
  it('covers every registered action', () => {
    expect(Object.keys(MATRIX).sort()).toEqual(Object.keys(commands).sort());
  });

  for (const [action, permitted] of Object.entries(MATRIX)) {
    it(action, async () => {
      for (const role of ROLES) {
        const res = await clients[role].command(action, {});
        const body = res.json() as { error?: string };
        if (permitted.includes(role)) {
          expect.soft(body.error, role + ' should pass the role check for ' + action).not.toBe('Access denied');
          expect.soft(res.statusCode, role + ' ' + action).toBeLessThan(500);
        } else {
          expect.soft([res.statusCode, body.error], role + ' must be denied ' + action).toEqual([403, 'Access denied']);
        }
      }
    });
  }

  it('malformed ids and values are client errors, never server faults', async () => {
    for (const data of [{ id: 'abc' }, { id: 99999999999 }, { id: -1 }, { id: 1.5 }, { id: { $ne: 1 } }]) {
      const res = await clients.Admin.command('user.toggle', data);
      expect(res.statusCode, JSON.stringify(data)).toBeGreaterThanOrEqual(400);
      expect(res.statusCode, JSON.stringify(data)).toBeLessThan(500);
    }
  });

  it('unknown actions and prototype keys are rejected', async () => {
    for (const action of ['nope', '__proto__', 'constructor', 'toString']) {
      const res = await clients.Admin.command(action, {});
      expect([res.statusCode, res.json().error]).toEqual([404, 'Unknown operation']);
    }
  });
});

describe('role projections', () => {
  for (const role of ROLES) {
    it(role + ' receives exactly its modules and data', async () => {
      const state = (await clients[role].state()).json();
      expect(state.modules).toEqual(MODULES[role]);
      expect(Object.keys(state).filter((k) => !COMMON.includes(k)).sort()).toEqual([...VIEW_KEYS[role]].sort());
    });
  }

  it('only Admin can export', async () => {
    for (const role of ROLES) {
      const res = await app.inject({ method: 'POST', url: '/api/export', headers: clients[role].headers, payload: {} });
      expect(res.statusCode, role).toBe(role === 'Admin' ? 200 : 403);
    }
  });
});
