import { useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router';
import { api, type WorkspaceState } from './api';
import { DESCRIPTIONS, ICONS, slug } from './modules';
import { Overview } from './pages/Overview';
import { Security } from './pages/Security';
import { Notifications } from './pages/Notifications';
import { Upcoming } from './pages/Upcoming';
import { Leads } from './pages/Leads';
import { Customers } from './pages/Customers';
import { Estimates } from './pages/Estimates';
import { Masters } from './pages/Masters';
import { Orders } from './pages/Orders';
import { Payments } from './pages/Payments';
import { Designing, Production } from './pages/Departments';
import { Invoices } from './pages/Invoices';
import { Dispatch } from './pages/Dispatch';
import { Leave, ReportDialog, Reports } from './pages/People';
import { ChangePassword } from './pages/ChangePassword';
import { toast } from './components/toast';

/** Application shell (docs 04/05): evergreen sidebar, breadcrumb header with Refresh, role/name footer. */
export function Shell({ state, refresh, onSignedOut }: { state: WorkspaceState; refresh: () => Promise<unknown>; onSignedOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const [reporting, setReporting] = useState(false);
  const location = useLocation();
  const modules = state.modules;
  const current = modules.find((m) => location.pathname === slug(m) || location.pathname.startsWith(slug(m) + '/')) ?? modules[0]!;
  const stage = current === 'Leads' ? decodeURIComponent(location.pathname.split('/')[2] ?? '') || null : null;
  const pageTitle = stage ?? current;

  if (state.mustChangePassword || changing) {
    return <ChangePassword forced={state.mustChangePassword} onDone={() => { setChanging(false); void refresh(); }} />;
  }
  if (state.gate) {
    return <section className="panel sign"><h1>Daily sales report required</h1><p>Submit your outstanding report for {state.gate} to open the CRM.</p>
      <div className="actions"><button type="button" onClick={() => setReporting(true)}>Submit report</button><button type="button" className="soft" onClick={() => api.logout().finally(onSignedOut)}>Sign out</button></div>
      {reporting && <ReportDialog state={state} refresh={refresh} onClose={() => setReporting(false)} />}</section>;
  }

  const page = (module: string) => {
    switch (module) {
      case 'Overview': return <Overview state={state} refresh={refresh} />;
      case 'Security': return <Security state={state} refresh={refresh} />;
      case 'Notifications': return <Notifications state={state} />;
      case 'Leads': return <Leads state={state} refresh={refresh} mode="all" stage={stage} />;
      case 'Customers': return <Customers state={state} refresh={refresh} />;
      case 'Estimates': return <Estimates state={state} refresh={refresh} />;
      case 'Orders': return <Orders state={state} refresh={refresh} />;
      case 'Payments': return <Payments state={state} refresh={refresh} />;
      case 'Designing': return <Designing state={state} refresh={refresh} />;
      case 'Production': return <Production state={state} refresh={refresh} />;
      case 'Invoices': return <Invoices state={state} refresh={refresh} />;
      case 'Dispatch': return <Dispatch state={state} refresh={refresh} />;
      case 'Reports': return <Reports state={state} refresh={refresh} />;
      case 'Leave': return <Leave state={state} refresh={refresh} />;
      case 'Masters': return <Masters state={state} refresh={refresh} />;
      case 'Recalled Leads': return <Leads state={state} refresh={refresh} mode="recalled" />;
      case 'Follow-ups': return <Leads state={state} refresh={refresh} mode="followups" />;
      default: return <Upcoming module={module} />;
    }
  };

  async function signOut() {
    await api.logout().catch(() => {});
    onSignedOut();
  }

  return (
    <div className="layout">
      <aside className={'sidebar' + (open ? ' open' : '')}>
        <button className="menu" aria-expanded={open} onClick={() => setOpen(!open)}>Menu</button>
        <div className="brand"><span className="mark">PR</span><span>P R HERBAL<small>CRM WORKSPACE</small></span></div>
        <nav className="nav" aria-label="CRM modules" onClick={() => setOpen(false)}>
          {modules.map((m) => m === 'Leads' ? (
            <details key={m} className="lead-menu" open={current === 'Leads'}>
              <summary><b aria-hidden="true">{ICONS.Leads}</b>Leads</summary>
              <ul>
                <li><NavLink to="/leads" end aria-current={current === 'Leads' && !stage ? 'page' : undefined}>All leads</NavLink></li>
                {(state.stages ?? []).map((s) => (
                  <li key={s}><NavLink to={'/leads/' + encodeURIComponent(s)} aria-current={stage === s ? 'page' : undefined}>{s}</NavLink></li>
                ))}
              </ul>
            </details>
          ) : (
            <NavLink key={m} to={slug(m)} className={({ isActive }) => 'navlink' + (isActive ? ' active' : '')}>
              <b aria-hidden="true">{ICONS[m]}</b>{m}
              {m === 'Notifications' && state.notifications.length > 0 && <span className="badge">{Math.min(state.notifications.length, 99)}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="profile">
          <strong>{state.me.name}</strong>{state.me.role}
          <div className="actions"><button type="button" onClick={() => setChanging(true)}>Password</button><button type="button" onClick={signOut}>Sign out</button></div>
        </div>
      </aside>
      <main className="main">
        <div className="top">
          <span>Workspace / {pageTitle}</span>
          <button type="button" className="soft" onClick={() => refresh().then(() => toast('Refreshed'), (e) => toast((e as Error).message))}>Refresh</button>
        </div>
        <div className="content">
          {current !== 'Overview' && <div className="pagehead"><div><h1>{pageTitle}</h1><p>{DESCRIPTIONS[current]}</p></div></div>}
          <Routes>
            {modules.map((m) => <Route key={m} path={slug(m) + (m === 'Leads' ? '/*' : '')} element={page(m)} />)}
            <Route path="*" element={<Navigate to={slug(modules[0]!)} replace />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}
