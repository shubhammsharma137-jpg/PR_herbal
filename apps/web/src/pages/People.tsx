import { useState } from 'react';
import { api, type WorkspaceState } from '../api';
import { FormDialog, Pill, Table, type DialogSpec } from '../components/ui';
import { lookups } from '../lookups';

/** Daily report dialog (doc 03 `reportForm`). When gated, the report is for the missing date. */
export function ReportDialog({ state, refresh, onClose }: { state: WorkspaceState; refresh: () => Promise<unknown>; onClose: () => void }) {
  return <FormDialog title={state.gate ? 'Daily report for ' + state.gate : 'Submit daily sales report'} submitLabel="Submit report" onClose={onClose}
    fields={[{ key: 'summary', label: 'Work summary (required)', required: true, textarea: true, wide: true }, { key: 'pending', label: 'Pending tasks', textarea: true, wide: true }]}
    onSubmit={async (d) => { await api.command('report.submit', { ...d, ...(state.gate ? { date: state.gate } : {}) }); await refresh(); return 'Report submitted'; }} />;
}

export function Reports({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const { person } = lookups(state);
  const sales = state.me.role === 'Sales';
  return <>
    <Table title="Daily reports" headers={['Report no.', 'Date', 'Sales user', 'Work summary', 'Pending tasks', 'Calls & activities', 'Estimates', 'Orders', 'Payment entries']}
      actions={sales && <button type="button" onClick={() => setOpen(true)}>Submit report</button>}
      rows={(state.reports ?? []).map((r) => [r.serial, r.date, person(r.userId), r.summary, r.pending || '—',
        r.counts['lead.activity'] ?? 0, r.counts['estimate.save'] ?? 0, r.counts['order.open'] ?? 0, r.counts['payment.record'] ?? 0])} />
    {open && <ReportDialog state={state} refresh={refresh} onClose={() => setOpen(false)} />}
  </>;
}

export function Leave({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const { person, sellers } = lookups(state);
  const admin = state.me.role === 'Admin';
  const exec = async (action: string, data: Record<string, unknown>, notice: string) => { await api.command(action, data); await refresh(); return notice; };
  const period: DialogSpec = {
    title: 'Leave period', submitLabel: admin ? 'Mark approved' : 'Request leave',
    fields: [...(admin ? [{ key: 'user', label: 'Sales user', required: true, choices: [['', 'Select Sales user'], ...sellers] as [string | number, string][] }] : []),
      { key: 'start', label: 'Starts', type: 'date', required: true }, { key: 'end', label: 'Ends', type: 'date', required: true }, { key: 'reason', label: 'Reason', required: true }],
    run: (d) => exec(admin ? 'leave.mark' : 'leave.request', d, admin ? 'Leave marked' : 'Leave requested'),
  };
  const review = (id: number, approve: boolean) => setDialog({ title: approve ? 'Approve leave' : 'Reject leave', fields: [], submitLabel: approve ? 'Approve' : 'Reject',
    extra: <p>{approve ? 'Approved leave skips new lead assignment and the daily report for those days.' : 'The salesperson will be notified.'}</p>,
    run: () => exec('leave.review', { id, approve }, approve ? 'Leave approved' : 'Leave rejected') });
  return <>
    <Table title="Leave requests" headers={['Leave no.', 'Sales user', 'Start', 'End', 'Reason', 'Status', 'Actions']}
      actions={<button type="button" onClick={() => setDialog(period)}>{admin ? 'Mark approved leave' : 'Request leave'}</button>}
      rows={(state.leaves ?? []).map((l) => [l.serial, person(l.userId), l.start, l.end, l.reason, <Pill value={l.status} />,
        <div className="actions">{admin && l.status === 'Pending' && <>
          <button type="button" className="soft" onClick={() => review(l.id, true)}>Approve</button>
          <button type="button" className="soft" onClick={() => review(l.id, false)}>Reject</button></>}</div>])} />
    {dialog && <FormDialog title={dialog.title} fields={dialog.fields} onSubmit={dialog.run} onClose={() => setDialog(null)} submitLabel={dialog.submitLabel}>{dialog.extra}</FormDialog>}
  </>;
}
