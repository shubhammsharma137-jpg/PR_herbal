import { useEffect, useState, type FormEvent } from 'react';
import { api, setCsrf } from '../api';

export function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [oidc, setOidc] = useState(false);
  useEffect(() => { api.authConfig().then((c) => setOidc(c.oidc)).catch(() => {}); }, []);
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const data = new FormData(ev.currentTarget);
    setBusy(true); setError('');
    try {
      const res = await api.login(String(data.get('email')), String(data.get('password')));
      setCsrf(res.csrf);
      onSignedIn();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <main>
      <section className="panel sign" aria-labelledby="sign-title">
        <div className="brand-entry"><span className="mark">PR</span><span>P R HERBAL<small>CRM WORKSPACE</small></span></div>
        <h1 id="sign-title">Sign in</h1>
        <p>Sign in to open this workspace.</p>
        {oidc && <a className="alt" href="/api/auth/oidc/start">Sign in with your company account</a>}
        <form onSubmit={submit}>
          <label>Email<input name="email" type="email" autoComplete="username" required /></label>
          <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
          <div className="form-footer"><button type="submit" disabled={busy}>Sign in</button><span className="error" role="alert">{error}</span></div>
        </form>
      </section>
    </main>
  );
}
