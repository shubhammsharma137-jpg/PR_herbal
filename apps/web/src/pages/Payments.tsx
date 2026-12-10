import { useState } from 'react';
import { api, type WorkspaceState } from '../api';
import { FormDialog, Pill, Table, type DialogSpec } from '../components/ui';
import { money } from '../format';
import { lookups } from '../lookups';
import { recordPaymentDialog } from './recordPayment';

export function Payments({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const { customerName } = lookups(state);
  const finance = ['Admin', 'Accounts'].includes(state.me.role);
  const canPay = ['Admin', 'Sales'].includes(state.me.role);
  const ref = (table: 'orders' | 'invoices', id: number) => (state[table] ?? []).find((r) => r.id === id)?.serial ?? '#' + id;
  const exec = async (action: string, data: Record<string, unknown>, notice: string) => { await api.command(action, data); await refresh(); return notice; };
  return <>
    <Table title="Payment receipts" headers={['Receipt no.', 'Customer', 'Reference', 'Amount', 'Payment date', 'Status', 'Allocations', 'Actions']}
      actions={canPay && <button type="button" onClick={() => setDialog(recordPaymentDialog(state, refresh))}>Record payment</button>}
      rows={(state.receipts ?? []).map((r) => [r.serial, customerName(r.customerId), <>{r.reference}<br /><small>{r.mode}</small></>, money(r.amount), r.date,
        <><Pill value={r.status} />{r.reviewReason && r.status === 'Rejected' && <><br /><small>{r.reviewReason}</small></>}{r.reversalReason && <><br /><small>{r.reversalReason}</small></>}</>,
        r.allocations.map((a) => <div key={a.id}>{(a.invoiceId ? 'Invoice ' + ref('invoices', a.invoiceId) : a.orderId ? 'Order ' + ref('orders', a.orderId) : a.amount < 0 ? 'Credit applied' : 'Unapplied credit') + ' · ' + money(a.amount)}</div>),
        <div className="actions">
          {finance && r.status === 'Pending' && r.recordedBy !== state.me.id && <button type="button" className="soft" onClick={() => setDialog({ title: 'Verify receipt', fields: [], extra: <p>Confirm {money(r.amount)} ({r.mode} {r.reference}) has reached the bank account.</p>, submitLabel: 'Verify', run: () => exec('payment.review', { id: r.id, approve: true }, 'Payment verified') })}>Verify</button>}
          {finance && r.status === 'Pending' && r.recordedBy !== state.me.id && <button type="button" className="soft" onClick={() => setDialog({ title: 'Reject receipt', fields: [{ key: 'reason', label: 'Reason', required: true }], run: (d) => exec('payment.review', { ...d, id: r.id, approve: false }, 'Payment rejected') })}>Reject</button>}
          {finance && r.status === 'Verified' && <button type="button" className="soft" onClick={() => setDialog({ title: 'Reverse receipt', fields: [{ key: 'reason', label: 'Reason', required: true }], extra: <p>Reversal adds compensating ledger entries. The original entries stay on record.</p>, run: (d) => exec('payment.reverse', { ...d, id: r.id }, 'Payment reversed') })}>Reverse</button>}
        </div>])} />
    {dialog && <FormDialog title={dialog.title} fields={dialog.fields} onSubmit={dialog.run} onClose={() => setDialog(null)} submitLabel={dialog.submitLabel}>{dialog.extra}</FormDialog>}
  </>;
}
