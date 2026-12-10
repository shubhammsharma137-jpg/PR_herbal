import { useState } from 'react';
import { api, type WorkspaceState } from '../api';
import { toast } from '../components/toast';
import { Table } from '../components/ui';
import { money } from '../format';
import { lookups } from '../lookups';
import { EstimateWorkspace } from './EstimateWorkspace';

/** Invoices (doc 03): issued snapshots with live balance; Admin/Accounts issue standalone invoices. */
export function Invoices({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [creating, setCreating] = useState(false);
  const { person, customerName } = lookups(state);
  const role = state.me.role;
  const finance = role === 'Admin' || role === 'Accounts';
  const ownsCustomer = (id: number) => (state.customers ?? []).some((c) => c.id === id && (role === 'Admin' || c.ownerId === state.me.id));
  const orderSerial = (id: number | null) => (id == null ? 'Standalone' : (state.orders ?? []).find((o) => o.id === id)?.serial ?? '#' + id);
  const repeat = (invoice: number) => api.command('estimate.repeat', { invoice }).then(refresh)
    .then(() => toast('Draft estimate created from invoice'), (e) => toast((e as Error).message));

  return <>
    <Table title="Invoices" headers={['Invoice no.', 'Order reference', 'Customer', 'Salesperson', 'Line items', 'Invoice total', 'Balance due', 'Actions']}
      actions={finance && <button type="button" onClick={() => setCreating(true)}>New invoice</button>}
      rows={(state.invoices ?? []).map((i) => [
        <>{i.serial}{i.previousReference && <><br /><small>Previous: {i.previousReference}</small></>}</>,
        orderSerial(i.orderId), customerName(i.customerId), person(i.salespersonId),
        (i.lines ?? []).map((l, n) => <div key={n}>{l.quantity} × {l.productName}</div>),
        money(i.total), money(i.due),
        <div className="actions">
          {role === 'Admin' && <button type="button" className="soft" onClick={() => api.download({ invoice: i.id }).then((n) => toast('Downloaded ' + n), (e) => toast((e as Error).message))}>Download invoice PDF</button>}
          {(role === 'Admin' || role === 'Sales') && ownsCustomer(i.customerId) && <button type="button" className="soft" onClick={() => repeat(i.id)}>Repeat estimate</button>}
        </div>,
      ])} />
    {creating && <EstimateWorkspace invoice state={state} refresh={refresh} context={{}} onClose={() => setCreating(false)} />}
  </>;
}
