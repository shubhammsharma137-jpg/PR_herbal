import { useState } from 'react';
import { api, type Order, type WorkspaceState } from '../api';
import { FormDialog, Pill, Table, type DialogSpec } from '../components/ui';
import { money } from '../format';
import { recordPaymentDialog } from './recordPayment';

export function PartyCell({ party }: { party?: Order['party'] }) {
  if (!party) return <>—</>;
  return <>{[party.name, party.reference, party.gstin && 'GSTIN ' + party.gstin, party.placeOfSupply, 'Salesperson: ' + (party.salespersonName || 'Unassigned')].filter(Boolean).map((t, i) => <div key={i}>{t}</div>)}</>;
}

/** Order workflow table (doc 03 `orderTable`); actions appear only in states and roles that allow them. */
export function OrderTable({ state, refresh, filter = () => true, showParty = false }: { state: WorkspaceState; refresh: () => Promise<unknown>; filter?: (o: Order) => boolean; showParty?: boolean }) {
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const role = state.me.role;
  const admin = role === 'Admin', sales = role === 'Sales', finance = admin || role === 'Accounts', canPay = admin || sales;
  const customer = (id: number) => (state.customers ?? []).find((c) => c.id === id);
  const exec = async (action: string, data: Record<string, unknown>, notice: string) => { await api.command(action, data); await refresh(); return notice; };
  const confirm = (title: string, text: string, action: string, data: Record<string, unknown>, notice: string) =>
    setDialog({ title, fields: [], extra: <p>{text}</p>, submitLabel: 'Confirm', run: () => exec(action, data, notice) });

  return <>
    <Table title="Order workflow" headers={['Order no.', showParty ? 'Party and salesperson' : 'Customer', 'Total', 'Old dues', 'Paid against order', 'Status', 'Production', 'Actions']}
      rows={(state.orders ?? []).filter(filter).map((o) => {
        const ownInvoice = (state.invoices ?? []).find((i) => i.orderId === o.id);
        const oldDues = Math.max(0, (customer(o.customerId)?.dues ?? 0) - (ownInvoice?.due ?? 0));
        const open = o.paid < o.total && ['Provisional', 'Confirmed', 'Invoiced'].includes(o.status);
        return [
          o.serial, showParty ? <PartyCell party={o.party} /> : o.party.name, money(o.total), money(oldDues),
          <>{money(o.paid)}{o.production === 'Waiting' && o.status === 'Confirmed' && <><br /><small>50% target {money(Math.ceil(o.total / 2))}</small></>}</>,
          <Pill value={o.status} />, <Pill value={o.production} />,
          <div className="actions">
            {canPay && open && <button type="button" className="soft" onClick={() => setDialog(recordPaymentDialog(state, refresh, customer(o.customerId), o))}>Record payment</button>}
            {canPay && open && <button type="button" className="soft" onClick={() => confirm('Apply customer credit', 'Apply existing verified credit to older invoices first, then to this order.', 'payment.applyCredit', { id: o.id }, 'Credit applied')}>Apply customer credit</button>}
            {o.status === 'Provisional' && canPay && <button type="button" className="soft" onClick={() => confirm('Confirm order', 'If no advance is linked, the CRM applies this customer’s verified credit to older invoices first, then to this order.', 'order.confirm', { id: o.id }, 'Order confirmed')}>Confirm order</button>}
            {o.status === 'Confirmed' && o.production === 'Waiting' && canPay && <button type="button" className="soft" onClick={() => setDialog({
              title: 'Approve production', fields: admin ? [{ key: 'reason', label: 'Override reason', required: true }] : [],
              extra: !admin ? <p>Needs at least 50% verified advance ({money(Math.ceil(o.total / 2))}). Available customer credit is applied first.</p> : undefined,
              run: (d) => exec('production.approve', { ...d, id: o.id }, 'Production approved') })}>{admin ? 'Override start' : 'Approve production'}</button>}
            {o.production === 'Complete' && o.status === 'Confirmed' && finance && <button type="button" className="soft" onClick={() => confirm('Issue invoice', 'Issue the tax invoice from this order’s estimate snapshot.', 'invoice.issue', { id: o.id }, 'Invoice issued')}>Issue invoice</button>}
            {o.status === 'Invoiced' && (admin || (finance && o.paid >= o.total)) && <button type="button" className="soft" onClick={() => setDialog({ title: 'Record dispatch', fields: [
              { key: 'courier', label: 'Courier', required: true }, { key: 'awb', label: 'LR/AWB', required: true }, { key: 'date', label: 'Dispatch date', type: 'date' },
              ...(admin && o.paid < o.total ? [{ key: 'reason', label: 'Override reason', required: true }] : [])], run: (d) => exec('dispatch.record', { ...d, id: o.id }, 'Dispatch recorded') })}>Record dispatch</button>}
            {o.status === 'Dispatched' && <button type="button" className="soft" onClick={() => confirm('Confirm delivery', 'Mark this order as delivered to the customer.', 'delivery.confirm', { id: o.id }, 'Delivery confirmed')}>Confirm delivery</button>}
          </div>,
        ];
      })} />
    {dialog && <FormDialog title={dialog.title} fields={dialog.fields} onSubmit={dialog.run} onClose={() => setDialog(null)} submitLabel={dialog.submitLabel}>{dialog.extra}</FormDialog>}
  </>;
}

export const Orders = ({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) => <OrderTable state={state} refresh={refresh} />;
