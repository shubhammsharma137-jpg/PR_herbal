import { useState } from 'react';
import { api, type DispatchRow, type WorkspaceState } from '../api';
import { FormDialog, Pill, Table } from '../components/ui';
import { OrderTable, PartyCell } from './Orders';

/**
 * Dispatch (doc 03 `dispatchView`). The Dispatch role gets a read-only desk: invoiced orders with
 * readiness, and the register without remarks. Admin/Accounts also see the invoiced-order workflow.
 */
export function Dispatch({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [remarkFor, setRemarkFor] = useState<DispatchRow | null>(null);
  const role = state.me.role;
  const restricted = role === 'Dispatch';
  const canRemark = role === 'Admin' || role === 'Sales';
  const finance = role === 'Admin' || role === 'Accounts';
  const order = (id: number) => (state.orders ?? []).find((o) => o.id === id);

  const register = (
    <Table title="Dispatch register"
      headers={['Dispatch no.', 'Order reference', 'Party and salesperson', 'Courier', 'LR/AWB', 'Dispatch date', ...(restricted ? [] : ['Remarks', 'Actions'])]}
      rows={(state.dispatches ?? []).map((d) => [
        d.serial, order(d.orderId)?.serial ?? '#' + d.orderId, <PartyCell party={order(d.orderId)?.party} />, d.courier, d.awb, d.date,
        ...(restricted ? [] : [
          <>{d.override && <div><small>Override: {d.override}</small></div>}{(d.remarks ?? []).map((r) => <div key={r.id}>{r.remark} <small>— {r.by}</small></div>)}</>,
          <div className="actions">{canRemark && <button type="button" className="soft" onClick={() => setRemarkFor(d)}>Add remark</button>}</div>,
        ]),
      ])} />
  );

  return <>
    {restricted && <Table title="Invoiced orders" headers={['Order reference', 'Party and salesperson', 'Dispatch readiness']}
      rows={(state.orders ?? []).filter((o) => o.status === 'Invoiced').map((o) => [o.serial, <PartyCell party={o.party} />, <Pill value={o.ready ? 'Ready for dispatch' : 'Awaiting clearance'} />])} />}
    {register}
    {finance && <OrderTable state={state} refresh={refresh} filter={(o) => o.status === 'Invoiced'} showParty />}
    {remarkFor && <FormDialog title="Add dispatch remark" submitLabel="Save" onClose={() => setRemarkFor(null)}
      fields={[{ key: 'remark', label: 'Remark', required: true, textarea: true }]}
      onSubmit={async (d) => { await api.command('dispatch.remark', { ...d, id: remarkFor.id }); await refresh(); return 'Remark added'; }} />}
  </>;
}
