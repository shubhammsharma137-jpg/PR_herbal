import { useState } from 'react';
import { api, type Customer, type WorkspaceState } from '../api';
import { FormDialog, InfoDialog, Pill, Table, type DialogSpec, type Field } from '../components/ui';
import { money } from '../format';
import { recordPaymentDialog } from './recordPayment';
import { lookups } from '../lookups';
import { EstimateWorkspace } from './EstimateWorkspace';

export function customerFields(state: WorkspaceState): Field[] {
  const { sellers } = lookups(state);
  return [
    { key: 'name', label: 'Customer or company', required: true }, { key: 'phone', label: 'Phone', required: true, type: 'tel' },
    { key: 'email', label: 'Email', type: 'email' }, { key: 'billing', label: 'Billing address', textarea: true }, { key: 'gstin', label: 'GSTIN' },
    ...(state.me.role !== 'Sales' ? [{ key: 'salesperson', label: 'Salesperson', required: true, choices: [['', 'Select salesperson'], ...sellers] } as Field] : []),
  ];
}

export function Customers({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const [quote, setQuote] = useState<number | null>(null);
  const [payments, setPayments] = useState<Customer | null>(null);
  const { person, sellers } = lookups(state);
  const admin = state.me.role === 'Admin';
  const canQuote = admin || state.me.role === 'Sales';
  const exec = async (action: string, data: Record<string, unknown>, notice?: string) => { await api.command(action, data); await refresh(); return notice; };

  const actions = (c: Customer) => (
    <div className="actions">
      {canQuote && <button type="button" className="soft" onClick={() => setDialog(recordPaymentDialog(state, refresh, c))}>Record payment</button>}
      {canQuote && <button type="button" className="soft" onClick={() => setQuote(c.id)}>Estimate</button>}
      {canQuote && <button type="button" className="soft" onClick={() => setDialog({ title: 'Add contact', fields: [{ key: 'name', label: 'Name', required: true }, { key: 'phone', label: 'Phone', required: true, type: 'tel' }], run: (d) => exec('customer.contact', { ...d, id: c.id }) })}>Add contact</button>}
      {canQuote && <button type="button" className="soft" onClick={() => setDialog({ title: 'Add address', fields: [{ key: 'kind', label: 'Type', required: true, choices: [['Billing', 'Billing'], ['Shipping', 'Shipping']] }, { key: 'address', label: 'Address', required: true, textarea: true }, { key: 'gstin', label: 'GSTIN' }], run: (d) => exec('customer.address', { ...d, id: c.id }) })}>Add address</button>}
      {admin && <button type="button" className="soft" onClick={() => setDialog({ title: 'Reassign customer account', fields: [{ key: 'owner', label: 'Sales owner', required: true, choices: [['', 'Select salesperson'], ...sellers], value: String(c.ownerId ?? '') }], run: (d) => exec('customer.assign', { ...d, id: c.id }, 'Account reassigned') })}>Reassign account</button>}
      {admin && c.contacts.some((x) => x.active) && <button type="button" className="soft" onClick={() => setDialog({ title: 'Correct contact', fields: [
        { key: 'contactId', label: 'Existing contact', required: true, choices: c.contacts.filter((x) => x.active).map((x) => [x.id, x.name + ' · ' + x.phone]) },
        { key: 'name', label: 'Corrected name', required: true }, { key: 'phone', label: 'Corrected phone', required: true, type: 'tel' }], run: (d) => exec('customer.contact', { ...d, id: c.id }) })}>Correct contact</button>}
    </div>
  );

  return <>
    <Table title="Customer accounts" headers={['Customer no.', 'Account', 'Salesperson', 'Phone', 'GSTIN', 'Old dues', 'Payments', 'Contacts & addresses', 'Actions']}
      actions={<button type="button" onClick={() => setDialog({ title: 'New customer', fields: customerFields(state), run: (d) => exec('customer.add', d, 'Customer created') })}>New customer</button>}
      rows={(state.customers ?? []).map((c) => [c.serial, c.name, person(c.ownerId), c.phone, c.gstin || '—', money(c.dues ?? 0),
        <button type="button" className="soft" onClick={() => setPayments(c)}>View payments</button>,
        [c.billing, ...c.addresses, ...c.contacts.filter((x) => x.active).map((x) => x.name + ' · ' + x.phone)].filter(Boolean).map((t, i) => <div key={i}>{t}</div>),
        actions(c)])} />
    {dialog && <FormDialog title={dialog.title} fields={dialog.fields} onSubmit={dialog.run} onClose={() => setDialog(null)}>{dialog.extra}</FormDialog>}
    {payments && <InfoDialog title={payments.name + ' · Payments'} onClose={() => setPayments(null)}>
      <p>Verified {money(payments.paymentTotals?.verified ?? 0)} · Pending {money(payments.paymentTotals?.pending ?? 0)} · Available credit {money(payments.paymentTotals?.credit ?? 0)}</p>
      <Table title="Receipts" headers={['Receipt no.', 'Reference', 'Payment date', 'Amount', 'Status']}
        rows={(state.receipts ?? []).filter((r) => r.customerId === payments.id).map((r) => [r.serial, r.reference, r.date, money(r.amount), <Pill value={r.status} />])} />
    </InfoDialog>}
    {quote != null && <EstimateWorkspace state={state} refresh={refresh} context={{ customer: quote }} onClose={() => setQuote(null)} />}
  </>;
}
