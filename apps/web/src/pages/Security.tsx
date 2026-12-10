import { useState } from 'react';
import { api, type WorkspaceState } from '../api';
import { FormDialog, Pill, Table, type Field } from '../components/ui';
import { date } from '../format';
import { toast } from '../components/toast';

const ROLES = ['Sales', 'Accounts', 'Designing', 'Production', 'Dispatch', 'Admin'];

export function Security({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [dialog, setDialog] = useState<null | { title: string; fields: Field[]; run: (d: Record<string, string>) => Promise<string | void> }>(null);
  const users = state.users ?? [];
  const company = state.company;
  const name = (id: number | null) => (id == null ? 'System' : users.find((u) => u.id === id)?.name ?? '#' + id);
  const exec = async (action: string, data: Record<string, unknown>, notice?: string) => { await api.command(action, data); await refresh(); return notice; };

  return (
    <>
      <Table title="User access" headers={['Name', 'Email', 'Role', 'Status', 'Actions']}
        actions={<button type="button" onClick={() => setDialog({
          title: 'Create user',
          fields: [
            { key: 'name', label: 'Name', required: true },
            { key: 'email', label: 'Sign-in email', type: 'email', required: true },
            { key: 'role', label: 'Role', required: true, choices: ROLES.map((r) => [r, r]) },
            { key: 'password', label: 'Temporary password (optional, 12+ characters)', type: 'password', autoComplete: 'new-password' },
          ],
          run: (d) => exec('user.create', { ...d, password: d.password || undefined }, 'User created'),
        })}>Invite user</button>}
        rows={users.map((u) => [u.name, u.email, <Pill value={u.role} />, <Pill value={u.active ? 'Active' : 'Disabled'} />,
          u.id === state.me.id ? '' : (
            <div className="actions">
              <button type="button" className="soft" onClick={() => setDialog({ title: 'Change account status', fields: [], run: () => exec('user.toggle', { id: u.id }) })}>{u.active ? 'Disable' : 'Enable'}</button>
              <button type="button" className="soft" onClick={() => setDialog({
                title: 'Reset password · ' + u.name,
                fields: [{ key: 'password', label: 'Temporary password (12+ characters)', type: 'password', required: true, autoComplete: 'new-password' }],
                run: (d) => exec('user.resetPassword', { id: u.id, password: d.password }, 'Temporary password set'),
              })}>Reset password</button>
            </div>
          )])} />
      <Table title="Company profile" headers={['Field', 'Printed on estimates and invoices']}
        actions={<>
          <button type="button" className="soft" onClick={() => api.download({}).then((n) => toast('Downloaded ' + n), (e) => toast((e as Error).message))}>Export workspace</button>
          <button type="button" onClick={() => setDialog({
            title: 'Company profile',
            fields: [
              { key: 'name', label: 'Company name', required: true, value: company?.name },
              { key: 'address', label: 'Address', textarea: true, value: company?.address },
              { key: 'gstin', label: 'GSTIN', value: company?.gstin },
              { key: 'stateCode', label: 'State code (if no GSTIN)', value: company?.stateCode },
              { key: 'phone', label: 'Phone', value: company?.phone },
              { key: 'email', label: 'Email', type: 'email', value: company?.email },
              { key: 'bank', label: 'Bank details', textarea: true, value: company?.bank },
              { key: 'footer', label: 'Footer note', value: company?.footer },
            ],
            run: (d) => exec('company.save', d, 'Company profile saved'),
          })}>Edit profile</button></>}
        rows={company ? [['Name', company.name], ['Address', company.address || '—'], ['GSTIN', company.gstin || '—'], ['State code', company.stateCode],
          ['Phone / email', [company.phone, company.email].filter(Boolean).join(' · ') || '—'], ['Bank details', company.bank || '—'], ['Footer note', company.footer || '—']] : []} />
      <Table title="Audit events" headers={['Event', 'Actor', 'Record', 'Time', 'Details']}
        rows={(state.audit ?? []).map((a) => [a.event, name(a.actorId), a.target ?? '', date(a.createdAt), a.detail])} />
      {dialog && <FormDialog title={dialog.title} fields={dialog.fields} onSubmit={dialog.run} onClose={() => setDialog(null)} />}
    </>
  );
}
