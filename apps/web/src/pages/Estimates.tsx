import { useState } from 'react';
import { api, type Estimate, type WorkspaceState } from '../api';
import { toast } from '../components/toast';
import { Pill, Table } from '../components/ui';
import { money } from '../format';
import { lookups } from '../lookups';
import { EstimateWorkspace } from './EstimateWorkspace';

export function Estimates({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [open, setOpen] = useState<{ existing?: Estimate; context: { customer?: number } } | null>(null);
  const { person, customerName } = lookups(state);
  const canQuote = ['Admin', 'Sales'].includes(state.me.role);
  return <>
    <Table title="Saved estimates" headers={['Estimate no.', 'Customer', 'Salesperson', 'Line items', 'Total', 'Status', 'Actions']}
      actions={canQuote && <button type="button" onClick={() => setOpen({ context: {} })}>New estimate</button>}
      rows={(state.estimates ?? []).map((e) => [
        <>{e.serial}{e.previousReference && <><br /><small>Previous: {e.previousReference}</small></>}</>,
        customerName(e.customerId), person(e.salespersonId ?? (state.customers ?? []).find((c) => c.id === e.customerId)?.ownerId),
        e.lines.map((l, i) => <div key={i}>{l.quantity} × {l.productName}</div>), money(e.total), <Pill value={e.status} />,
        <div className="actions">
          {e.status === 'Draft' && canQuote && <button type="button" className="soft" onClick={() => setOpen({ existing: e, context: { customer: e.customerId } })}>Edit</button>}
          {e.status === 'Final' && canQuote && !(state.orders ?? []).some((o) => o.estimateId === e.id) && <button type="button" className="soft"
            onClick={() => api.command('order.open', { estimate: e.id }).then(refresh).then(() => toast('Provisional order opened'), (err) => toast((err as Error).message))}>Open order</button>}
          {e.status === 'Final' && state.me.role === 'Admin' && <button type="button" className="soft"
            onClick={() => api.download({ estimate: e.id }).then((n) => toast('Downloaded ' + n), (err) => toast((err as Error).message))}>Download PDF</button>}
        </div>,
      ])} />
    {open && <EstimateWorkspace state={state} refresh={refresh} context={open.context} existing={open.existing} onClose={() => setOpen(null)} />}
  </>;
}
