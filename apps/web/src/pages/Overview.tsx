import type { WorkspaceState } from '../api';
import { Table } from '../components/ui';
import { date, todayLabel } from '../format';

export function Overview({ state }: { state: WorkspaceState }) {
  return (
    <>
      <section className="hero"><div><h1>Operations overview</h1><p>{todayLabel()} · Jaipur, India</p></div></section>
      <Table title="Recent notifications" headers={['Update', 'Time']} rows={state.notifications.slice(0, 5).map((n) => [n.text, date(n.at)])} />
    </>
  );
}
