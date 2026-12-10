import { useState } from 'react';
import { api, type Order, type WorkspaceState } from '../api';
import { FormDialog, Pill, Table, type DialogSpec } from '../components/ui';
import { PartyCell } from './Orders';

type Kind = 'Designing' | 'Production';

/** Next stages offered per department (doc 03 `department`); the server re-validates every move. */
const STAGES: Record<Kind, Record<string, string[]>> = {
  Designing: { Waiting: ['Design Complete'], 'Design Complete': ['Label Mailed'], 'Label Mailed': ['Label Received'] },
  Production: { Approved: ['In Progress', 'Hold'], 'In Progress': ['Hold', 'Complete'], Hold: ['In Progress'] },
};

const itemText = (o: Order) => (o.items ?? []).map((x, i) => (
  <div key={i}>{[x.quantity + ' × ' + x.productName, x.bottleName, x.boxName, x.description].filter(Boolean).join(' · ')}</div>
));

/** Designing or Production queue: confirmed orders only, with stage buttons for the allowed next steps. */
export function DepartmentQueue({ kind, state, refresh }: { kind: Kind; state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const design = kind === 'Designing';
  const key = design ? 'design' : 'production';
  const canAct = state.me.role === 'Admin' || state.me.role === kind;
  const rows = (state.orders ?? []).filter((o) => o.status === undefined || o.status !== 'Provisional');

  const move = (o: Order, stage: string) => setDialog({
    title: stage,
    fields: stage === 'Hold' ? [{ key: 'reason', label: 'Hold reason', required: true, textarea: true }]
      : design ? [{ key: 'remark', label: 'Remark', textarea: true }] : [],
    extra: <p>{(design ? o.designSerial + ' · ' : '') + o.serial} moves from {o[key]} to {stage}.</p>,
    submitLabel: 'Update',
    run: async (d) => {
      await api.command(design ? 'design.update' : 'production.update', { ...d, id: o.id, stage });
      await refresh();
      return stage === 'Hold' ? 'Production on hold' : stage + ' recorded';
    },
  });

  return <>
    <Table title={kind + ' queue'}
      headers={[...(design ? ['Designing no.'] : []), 'Order reference', ...(design ? ['Party and salesperson'] : ['Client name', 'Salesperson']), 'Stage', 'Items / instructions', 'Actions']}
      empty={design ? 'No confirmed orders are waiting for artwork.' : 'No confirmed orders in production.'}
      rows={rows.map((o) => [
        ...(design ? [o.designSerial ?? '—'] : []),
        o.serial,
        ...(design ? [<PartyCell party={o.party} />] : [o.clientName ?? o.party?.name ?? '—', (o.salespersonName ?? o.party?.salespersonName) || 'Unassigned']),
        <Pill value={o[key]} />,
        <>{itemText(o)}{!design && o.holdReason && <div><strong>Hold:</strong> {o.holdReason}</div>}</>,
        <div className="actions">
          {canAct && (STAGES[kind][o[key]] ?? []).map((stage) => (
            <button key={stage} type="button" className="soft" onClick={() => move(o, stage)}>{stage}</button>
          ))}
        </div>,
      ])} />
    {dialog && <FormDialog title={dialog.title} fields={dialog.fields} onSubmit={dialog.run} onClose={() => setDialog(null)} submitLabel={dialog.submitLabel}>{dialog.extra}</FormDialog>}
  </>;
}

/** Stock on hand (Admin and Production). Quantities are stored in hundredths. */
export function StockTable({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const admin = state.me.role === 'Admin';
  const qty = (n: number) => (n / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return <>
    <Table title="Stock on hand" headers={['Material', 'Available', 'Unit']}
      rows={(state.stock ?? []).map((s) => [s.name, qty(s.available), s.unit])}
      actions={admin && <button type="button" onClick={() => setOpen(true)}>Set stock</button>} />
    {open && <FormDialog title="Set stock on hand" submitLabel="Save" onClose={() => setOpen(false)}
      fields={[{ key: 'name', label: 'Material name', required: true }, { key: 'unit', label: 'Unit', required: true }, { key: 'available', label: 'Available amount', required: true }]}
      onSubmit={async (d) => { await api.command('stock.set', d); await refresh(); return 'Stock updated'; }} />}
  </>;
}

export const Designing = ({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) => <DepartmentQueue kind="Designing" state={state} refresh={refresh} />;
export const Production = ({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) => <>
  <DepartmentQueue kind="Production" state={state} refresh={refresh} />
  <StockTable state={state} refresh={refresh} />
</>;
