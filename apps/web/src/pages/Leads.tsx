import { useState, type ReactNode } from 'react';
import { api, type Lead, type WorkspaceState } from '../api';
import { FormDialog, InfoDialog, Pill, Table, type DialogSpec, type Field } from '../components/ui';
import { mapLeadCsv, type LeadCandidate } from '../csv';
import { date } from '../format';
import { EstimateWorkspace } from './EstimateWorkspace';

type Mode = 'all' | 'recalled' | 'followups';
const IST = 19_800_000;
const ACTIVITY_KINDS = ['Call', 'Communication', 'Completed follow-up', 'Schedule follow-up', 'Stage'];
const HEADERS = ['Lead no.', 'Customer name', 'Company name', 'Phone', 'Product requirement', 'Stage', 'Sales owner', 'Follow-up', 'Actions'];

/** tel/WhatsApp links (doc 03 `leadContactActions`). Indian 10-digit numbers get +91. */
function contactLinks(phone: string | null) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!/^\d{10,15}$/.test(digits)) return null;
  const number = digits.length === 10 ? '91' + digits : digits;
  const chat = 'https://wa.me/' + number;
  const android = /Android/i.test(navigator.userAgent);
  return (
    <>
      <a className="contact-action" href={'tel:+' + number}>Call</a>
      <a className="contact-action" href={chat} target="_blank" rel="noopener noreferrer">WhatsApp</a>
      {android && <a className="contact-action" href={'intent://send?phone=' + number + '#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=' + encodeURIComponent(chat) + ';end'}>WhatsApp Business</a>}
    </>
  );
}

export function Leads({ state, refresh, mode, stage }: { state: WorkspaceState; refresh: () => Promise<unknown>; mode: Mode; stage?: string | null }) {
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const [quote, setQuote] = useState<number | null>(null);
  const [info, setInfo] = useState<{ title: string; body: ReactNode } | null>(null);
  const admin = state.me.role === 'Admin';
  const sales = state.me.role === 'Sales';
  const sellers = (state.salespeople ?? []).filter((u) => u.active).map((u) => [u.id, u.name] as [number, string]);
  const owner = (id: number | null) => (id == null ? 'Unassigned' : (state.salespeople ?? []).find((u) => u.id === id)?.name ?? (id === state.me.id ? state.me.name : '#' + id));
  const exec = async (action: string, data: Record<string, unknown>, notice?: string) => { const r = await api.command<any>(action, data); await refresh(); return notice ?? r; };
  const stageChoices: [string, string][] = [['', 'None'], ...(state.stages ?? []).map((s) => [s, s] as [string, string])];

  const requirement = (row: Lead) => setDialog({
    title: 'Product requirement',
    fields: [{ key: 'productRequirement', label: 'Product requirement', textarea: true, required: true, value: row.productRequirement || row.enquiry?.product || '' }],
    run: (d) => exec('lead.productRequirement', { ...d, id: row.id }),
  });

  const activity = (row: Lead, kind = 'Call', request: number | null = null) => setDialog({
    title: 'Log lead activity',
    fields: [
      { key: 'kind', label: 'Activity', choices: ACTIVITY_KINDS.map((k) => [k, k]), value: kind },
      { key: 'stage', label: 'Lead stage', choices: stageChoices },
      { key: 'followup', label: 'Follow-up (IST)', type: 'datetime-local' },
      { key: 'remark', label: 'Remark', textarea: true },
    ],
    run: (d) => exec('lead.activity', { ...d, id: row.id, request, followup: d.followup ? d.followup + '+05:30' : '' }),
  });

  const assign = (row: Lead) => setDialog({
    title: 'Assign lead', fields: [{ key: 'owner', label: 'Sales owner', required: true, choices: [['', 'Select salesperson'], ...sellers], value: String(row.ownerId ?? '') }],
    run: (d) => exec('lead.assign', { ...d, id: row.id }, 'Lead assigned'),
  });

  const enquiry = (row: Lead) => {
    const e = row.enquiry ?? {};
    const items: [string, string | null | undefined][] = [['Customer name', row.customerName || row.name], ['Company name', row.companyName || e.company], ['Phone', row.phone], ['Email', row.email],
      ['Product', e.product], ['Subject', e.subject], ['Message', e.message], ['Location', [e.city, e.state].filter(Boolean).join(', ')],
      ['Query ID', row.externalId?.split(':').at(-1)], ['Enquiry time', e.time]];
    setInfo({ title: 'IndiaMART enquiry', body: <dl>{items.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt><strong>{k}</strong></dt><dd style={{ whiteSpace: 'pre-wrap' }}>{v}</dd></div>)}</dl> });
  };

  const addLead = () => setDialog({
    title: 'Add lead',
    fields: [
      { key: 'customerName', label: 'Customer name', required: true }, { key: 'companyName', label: 'Company name (optional)' },
      { key: 'phone', label: 'Phone', required: true, type: 'tel' }, { key: 'email', label: 'Email', type: 'email' },
      { key: 'productRequirement', label: 'Product requirement', textarea: true, required: true },
      ...(admin ? [{ key: 'owner', label: 'Assignment for new customers', choices: [['', 'Round-robin'], ...sellers] } as Field] : []),
    ],
    run: async (d) => { const r = await api.command<{ assignedToExistingSalesperson?: boolean }>('lead.add', d); await refresh(); return r.assignedToExistingSalesperson ? 'Lead saved for the existing salesperson' : 'Lead added'; },
  });

  const importCsv = () => setDialog({
    title: 'Preview lead import',
    fields: [
      { key: 'file', label: 'CSV file', type: 'file', accept: '.csv,text/csv', wide: true },
      { key: 'owner', label: 'Assignment for new customers', choices: [['', 'Round-robin'], ...sellers] },
      { key: 'csv', label: 'Or paste CSV with a header row', textarea: true },
    ],
    submitLabel: 'Preview',
    run: async (d, form) => {
      const file = form.get('file');
      if (file instanceof File && file.size > 150_000) throw new Error('Select a CSV file smaller than 150 KB');
      const text = file instanceof File && file.size ? await file.text() : d.csv ?? '';
      const rows = mapLeadCsv(text);
      if (rows.length > 500) throw new Error('Import at most 500 rows at a time');
      setTimeout(() => confirmImport(rows, d.owner ?? ''), 0);
      return 'Review the preview';
    },
  });

  const confirmImport = (rows: LeadCandidate[], ownerId: string) => {
    const known = new Set([...(state.leads ?? []), ...(state.recalled ?? [])].map((l) => l.phone));
    const repeats = rows.filter((r) => known.has((r.phone ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, ''))).length;
    setDialog({
      title: 'Confirm CSV import', fields: [], submitLabel: 'Import',
      extra: <>
        <p>{rows.length} records · {repeats} matching phone numbers. Repeat enquiries retain their salesperson.</p>
        <Table title="Mapped preview" headers={['Customer name', 'Company name', 'Phone', 'Product requirement']} rows={rows.slice(0, 8).map((r) => [r.customerName, r.companyName, r.phone, r.productRequirement])} />
      </>,
      run: async () => {
        const res = await api.command<{ results: { duplicate?: boolean; error?: string; row: number }[] }>('lead.import', { rows, owner: ownerId });
        await refresh();
        const errors = res.results.filter((r) => r.error);
        const added = res.results.filter((r) => !r.duplicate && !r.error).length;
        return added + ' leads imported' + (errors.length ? ' · ' + errors.length + ' rows skipped (first: row ' + errors[0]!.row + ', ' + errors[0]!.error + ')' : '');
      },
    });
  };

  const indiaMart = async () => {
    const config = await api.indiaMart();
    setInfo({ title: 'IndiaMART Push API', body: !config.webhook ? <p>The webhook is awaiting configuration. Set INDIAMART_WEBHOOK_TOKEN on the server.</p> : <>
      <p>In IndiaMART Lead Manager, open Import/Export Leads → Push API. Choose Other, enter P R Herbal CRM, and paste this URL. Complete the OTP activation in IndiaMART.</p>
      <label>Private webhook URL<input readOnly value={config.webhook} onFocus={(e) => e.currentTarget.select()} /></label>
      <div className="form-footer"><button type="button" onClick={() => navigator.clipboard.writeText(config.webhook!)}>Copy URL</button></div>
      <p>Leads received: {config.received} · Last received: {date(config.lastReceived)}</p>
    </> });
  };

  const manageStages = () => setDialog({
    title: 'Manage lead stages',
    fields: [{ key: 'labels', label: 'Stages, one per line', textarea: true, value: (state.stages ?? []).join('\n') }, { key: 'moveTo', label: 'Fallback stage for migrated leads' }],
    run: (d) => exec('stage.save', { ...d, labels: (d.labels ?? '').split('\n').map((s) => s.trim()).filter(Boolean) }, 'Stages saved'),
  });

  const rows = (list: Lead[], recalled = false) => list.map((row) => [
    <>{row.serial}{row.previousReference && <><br /><small>Previous: {row.previousReference}</small></>}</>,
    <>{row.customerName || row.name || '—'}{row.source === 'IndiaMART' && <><br /><Pill value="IndiaMART" /></>}</>,
    row.companyName || row.enquiry?.company || '—',
    row.phone || row.email,
    row.productRequirement || row.enquiry?.product || <span className="error">Required</span>,
    <Pill value={recalled ? row.recallReason ?? 'Recalled' : row.stage} />,
    owner(row.ownerId),
    date(row.followup),
    <div className="actions">
      {(!recalled || admin) && <button type="button" className="soft" onClick={() => requirement(row)}>Product requirement</button>}
      {row.enquiry && <button type="button" className="soft" onClick={() => enquiry(row)}>Enquiry details</button>}
      {!recalled && <button type="button" className="soft" onClick={() => activity(row)}>Log activity</button>}
      {!recalled && sales && <button type="button" className="soft" onClick={() => exec('call.request', { id: row.id }).then(() => undefined)}>Request call</button>}
      {!recalled && contactLinks(row.phone)}
      {!recalled && <button type="button" className="soft" onClick={() => setQuote(row.id)}>Estimate</button>}
      {admin && <button type="button" className="soft" onClick={() => assign(row)}>{recalled ? 'Reassign' : 'Assign'}</button>}
    </div>,
  ]);

  let body: ReactNode;
  if (mode === 'recalled') {
    body = <Table title="Recall queue" headers={HEADERS} rows={rows(state.recalled ?? [], true)} />;
  } else if (mode === 'followups') {
    const today = new Date(Date.now() + IST).toISOString().slice(0, 10);
    const label = (l: Lead) => Date.parse(l.followup!) < Date.now() ? 'Overdue' : new Date(Date.parse(l.followup!) + IST).toISOString().slice(0, 10) === today ? 'Today' : 'Upcoming';
    const due = (state.leads ?? []).filter((l) => l.followup).sort((a, b) => a.followup!.localeCompare(b.followup!));
    body = ['Overdue', 'Today', 'Upcoming'].map((g) => <Table key={g} title={g} headers={HEADERS} rows={rows(due.filter((l) => label(l) === g))} />);
  } else {
    const list = (state.leads ?? []).filter((l) => !stage || l.stage === stage);
    const calls = (state.callRequests ?? []).map((c) => ({ c, lead: (state.leads ?? []).find((l) => l.id === c.leadId) })).filter((x) => x.lead && (!stage || x.lead.stage === stage));
    body = <>
      <Table title="Lead queue" headers={HEADERS} rows={rows(list)} empty={stage ? 'No leads in this stage.' : undefined}
        actions={<>
          <button type="button" onClick={addLead}>Add lead</button>
          {admin && <button type="button" className="soft" onClick={importCsv}>Import CSV</button>}
          {admin && <button type="button" className="soft" onClick={() => indiaMart().catch((e) => alert((e as Error).message))}>IndiaMART setup</button>}
          {admin && <button type="button" className="soft" onClick={manageStages}>Lead stages</button>}
        </>} />
      {calls.length > 0 && <Table title="Mobile call requests" headers={['Call no.', 'Enquiry', 'Requested', 'Dial', 'Log']} rows={calls.map(({ c, lead }) => [
        c.serial, lead!.name, date(c.createdAt), <a href={'tel:' + lead!.phone}>Open phone dialer</a>,
        <button type="button" className="soft" onClick={() => activity(lead!, 'Call', c.id)}>Complete call</button>])} />}
    </>;
  }

  return <>
    {body}
    {dialog && <FormDialog title={dialog.title} fields={dialog.fields} onSubmit={dialog.run} onClose={() => setDialog(null)} submitLabel={dialog.submitLabel}>{dialog.extra}</FormDialog>}
    {quote != null && <EstimateWorkspace state={state} refresh={refresh} context={{ lead: quote }} onClose={() => setQuote(null)} />}
    {info && <InfoDialog title={info.title} onClose={() => setInfo(null)}>{info.body}</InfoDialog>}
  </>;
}
