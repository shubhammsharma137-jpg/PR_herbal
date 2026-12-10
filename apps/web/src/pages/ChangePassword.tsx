import { useState, type FormEvent } from 'react';
import { api, setCsrf } from '../api';
import { toast } from '../components/toast';

export function ChangePassword({ forced, onDone }: { forced: boolean; onDone: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const data = new FormData(ev.currentTarget);
    if (data.get('next') !== data.get('confirm')) { setError('New passwords do not match'); return; }
    setBusy(true); setError('');
    try {
      const res = await api.changePassword(String(data.get('current')), String(data.get('next')));
      setCsrf(res.csrf);
      toast('Password changed');
      onDone();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="panel sign">
      <h1>{forced ? 'Set a new password' : 'Change password'}</h1>
      <p>{forced ? 'Your administrator gave you a temporary password. Choose your own to continue.' : 'Use at least 12 characters.'}</p>
      <form onSubmit={submit}>
        <label>Current password<input name="current" type="password" autoComplete="current-password" required /></label>
        <label>New password (12+ characters)<input name="next" type="password" autoComplete="new-password" minLength={12} required /></label>
        <label>Confirm new password<input name="confirm" type="password" autoComplete="new-password" minLength={12} required /></label>
        <div className="form-footer"><button type="submit" disabled={busy}>Save password</button><span className="error" role="alert">{error}</span></div>
      </form>
    </section>
  );
}
