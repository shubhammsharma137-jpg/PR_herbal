import type { WorkspaceState } from '../api';
import { Table } from '../components/ui';
import { date, todayLabel } from '../format';

export function Overview({ state }: { state: WorkspaceState }) {
  return (
    <>
      <section className="hero"><div><h1>Operations overview</h1><p>{todayLabel()} · Jaipur, India</p></div></section>
      <div className="metrics">
        {state.leads && <div className="card"><span>Active leads</span><strong>{state.leads.length}</strong></div>}
        {state.leads && <div className="card"><span>Follow-ups due</span><strong>{state.leads.filter((l) => l.followup && Date.parse(l.followup) < Date.now() + 86_400_000).length}</strong></div>}
        {state.recalled && state.me.role === 'Admin' && <div className="card"><span>Recalled leads</span><strong>{state.recalled.length}</strong></div>}
      </div>
      <Table title="Recent notifications" headers={['Update', 'Time']} rows={state.notifications.slice(0, 5).map((n) => [n.text, date(n.at)])} />
    </>
  );
}
