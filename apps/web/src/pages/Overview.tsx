import type { WorkspaceState } from '../api';
import { Table } from '../components/ui';
import { date, money, todayLabel } from '../format';
import { OrderTable } from './Orders';
import { DepartmentQueue } from './Departments';
import { ReportDialog } from './People';
import { useState } from 'react';

export function Overview({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const role = state.me.role;
  const [reporting, setReporting] = useState(false);
  const department = role === 'Designing' || role === 'Production' ? role : null;
  const orders = state.orders ?? [];
  if (department) return (
    <>
      <section className="hero"><div><h1>Operations overview</h1><p>{todayLabel()} · Jaipur, India</p></div></section>
      <div className="metrics">
        {department === 'Designing'
          ? <><div className="card"><span>Design tasks</span><strong>{orders.length}</strong></div><div className="card"><span>Labels received</span><strong>{orders.filter((o) => o.design === 'Label Received').length}</strong></div></>
          : <><div className="card"><span>Production jobs</span><strong>{orders.length}</strong></div><div className="card"><span>On hold</span><strong>{orders.filter((o) => o.production === 'Hold').length}</strong></div></>}
      </div>
      <Table title="Recent notifications" headers={['Update', 'Time']} rows={state.notifications.slice(0, 5).map((n) => [n.text, date(n.at)])} />
      <DepartmentQueue kind={department} state={state} refresh={refresh} />
    </>
  );
  return (
    <>
      <section className="hero"><div><h1>Operations overview</h1><p>{todayLabel()} · Jaipur, India</p></div>
        {role === 'Sales' && <div className="actions"><button type="button" onClick={() => setReporting(true)}>Submit daily report</button></div>}</section>
      {reporting && <ReportDialog state={state} refresh={refresh} onClose={() => setReporting(false)} />}
      <div className="metrics">
        {state.leads && <div className="card"><span>Active leads</span><strong>{state.leads.length}</strong></div>}
        {state.leads && <div className="card"><span>Follow-ups due</span><strong>{state.leads.filter((l) => l.followup && Date.parse(l.followup) < Date.now() + 86_400_000).length}</strong></div>}
        {state.orders && <div className="card"><span>Open orders</span><strong>{state.orders.filter((o) => o.status !== 'Delivered').length}</strong></div>}
        {state.receipts && <div className="card"><span>Payments to verify</span><strong>{state.receipts.filter((r) => r.status === 'Pending').length}</strong></div>}
        {state.invoices && <div className="card"><span>Open receivables</span><strong>{money(state.invoices.reduce((s, i) => s + i.due, 0))}</strong></div>}
        {state.recalled && state.me.role === 'Admin' && <div className="card"><span>Recalled leads</span><strong>{state.recalled.length}</strong></div>}
      </div>
      <Table title="Recent notifications" headers={['Update', 'Time']} rows={state.notifications.slice(0, 5).map((n) => [n.text, date(n.at)])} />
      {state.orders && <OrderTable state={state} refresh={refresh} />}
    </>
  );
}
