import { api, type Customer, type Order, type WorkspaceState } from '../api';
import type { DialogSpec } from '../components/ui';

/** "Record payment" dialog (doc 03 `recordPayment`). The order list follows the chosen customer. */
export function recordPaymentDialog(state: WorkspaceState, refresh: () => Promise<unknown>, account?: Customer, order?: Order): DialogSpec {
  const openOrders = (customerId?: number) => (state.orders ?? []).filter((o) => o.customerId === customerId && o.paid < o.total && ['Provisional', 'Confirmed', 'Invoiced'].includes(o.status));
  return {
    title: 'Record payment' + (account ? ' · ' + account.name : order ? ' · ' + order.party.name : ''),
    fields: [
      ...(!account && !order ? [{ key: 'customer', label: 'Customer', required: true, choices: [['', 'Select customer'], ...(state.customers ?? []).map((c) => [c.id, c.name] as [number, string])] as [string | number, string][] }] : []),
      ...(!order ? [{ key: 'order', label: 'Apply remainder to order', choices: [['', 'Keep remainder as customer credit'], ...(account ? openOrders(account.id) : (state.orders ?? []).filter((o) => o.paid < o.total)).map((o) => [o.id, o.serial + ' · ' + o.party.name] as [number, string])] as [string | number, string][] }] : []),
      { key: 'amount', label: 'Amount (INR)', required: true, autoComplete: 'off' }, { key: 'mode', label: 'Mode', required: true, choices: [['', 'Select mode'], ...['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque', 'Cash'].map((m) => [m, m] as [string, string])] },
      { key: 'reference', label: 'Payment reference (UTR / cheque no.)', required: true }, { key: 'date', label: 'Payment date', type: 'date' }, { key: 'remark', label: 'Notes', textarea: true },
    ],
    extra: <p>Each receipt is recorded separately and stays Pending until Accounts verifies it. Verified payments cover older invoice balances first.</p>,
    run: async (d) => {
      const data: Record<string, unknown> = { ...d, ...(account ? { customer: account.id } : {}), ...(order ? { order: order.id, customer: order.customerId } : {}) };
      if (!data.order) delete data.order;
      await api.command('payment.record', data);
      await refresh();
      return 'Payment recorded for verification';
    },
  };
}
