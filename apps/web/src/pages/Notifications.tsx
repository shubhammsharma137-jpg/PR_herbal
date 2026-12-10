import type { WorkspaceState } from '../api';
import { Table } from '../components/ui';
import { date } from '../format';

export const Notifications = ({ state }: { state: WorkspaceState }) =>
  <Table title="Inbox" headers={['Update', 'Time']} rows={state.notifications.map((n) => [n.text, date(n.at)])} />;
