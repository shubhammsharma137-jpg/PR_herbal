import { useState } from 'react';
import { api, type WorkspaceState } from '../api';
import { FormDialog, Pill, Table, type Field } from '../components/ui';
import { date } from '../format';

const ROLES = ['Sales', 'Accounts', 'Designing', 'Production', 'Dispatch', 'Admin'];

export function Security({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [dialog, setDialog] = useState<null | { title: string; fields: Field[]; run: (d: Record<string, string>) => Promise<string | void> }>(null);
  const users = state.users ?? [];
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
      <Table title="Audit events" headers={['Event', 'Actor', 'Record', 'Time', 'Details']}
        rows={(state.audit ?? []).map((a) => [a.event, name(a.actorId), a.target ?? '', date(a.createdAt), a.detail])} />
      {dialog && <FormDialog title={dialog.title} fields={dialog.fields} onSubmit={dialog.run} onClose={() => setDialog(null)} />}
    </>
  );
}
