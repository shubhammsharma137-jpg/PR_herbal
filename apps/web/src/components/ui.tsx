import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from './toast';

const PENDING = ['Provisional', 'Pending', 'Waiting', 'Hold', 'Draft', 'Disabled', 'Awaiting clearance'];
export const Pill = ({ value }: { value: string }) => <span className={'pill' + (PENDING.includes(value) ? ' warn' : '')}>{value}</span>;

/** Generic panel table (doc 03 `table`): columns in order, "No records to show." when empty. */
export function Table({ title, headers, rows, actions, empty = 'No records to show.' }: {
  title: string; headers: string[]; rows: ReactNode[][]; actions?: ReactNode; empty?: string;
}) {
  return (
    <section className="panel">
      <div className="panel-head"><h2>{title}</h2><div className="actions">{actions}</div></div>
      {rows.length ? (
        <div className="scroller">
          <table>
            <thead><tr>{headers.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : <p className="empty">{empty}</p>}
    </section>
  );
}

export interface Field {
  key: string; label: string; type?: string; required?: boolean; value?: string;
  choices?: [string | number, string][]; textarea?: boolean; wide?: boolean; autoComplete?: string; accept?: string;
}

/**
 * Shared modal form (doc 03 `open`): native <dialog>, close control, required attributes,
 * Save button disabled while submitting, inline server error, toast on success, focus restored on close.
 */
export function FormDialog({ title, fields, onSubmit, onClose, children, submitLabel = 'Save' }: {
  title: string; fields: Field[]; onSubmit: (data: Record<string, string>, form: FormData) => Promise<string | void>;
  onClose: () => void; children?: ReactNode; submitLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => opener?.focus?.();
  }, []);
  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const form = new FormData(ev.currentTarget);
      const data = Object.fromEntries([...form].filter(([, v]) => typeof v === 'string')) as Record<string, string>;
      const notice = await onSubmit(data, form);
      toast(typeof notice === 'string' ? notice : 'Saved');
      onClose();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="dialog-title">
      <article>
        <header><h2 id="dialog-title">{title}</h2><button type="button" className="soft" onClick={onClose} aria-label="Close">×</button></header>
        <form onSubmit={submit}>
          <div className="form-grid">
            {fields.map((f) => (
              <label key={f.key} className={f.wide || f.textarea ? 'wide' : ''}>{f.label}
                {f.choices ? (
                  <select name={f.key} required={f.required} defaultValue={f.value ?? ''}>
                    {f.choices.map(([k, l]) => <option key={String(k)} value={k}>{l}</option>)}
                  </select>
                ) : f.textarea ? (
                  <textarea name={f.key} required={f.required} defaultValue={f.value} />
                ) : (
                  <input name={f.key} type={f.type ?? 'text'} required={f.required} defaultValue={f.value} autoComplete={f.autoComplete} accept={f.accept} />
                )}
              </label>
            ))}
          </div>
          {children}
          <div className="form-footer">
            <button type="submit" disabled={busy}>{submitLabel}</button>
            <span className="error" role="alert">{error}</span>
          </div>
        </form>
      </article>
    </dialog>
  );
}

/** Read-only modal (enquiry details, integration setup). */
export function InfoDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const opener = document.activeElement as HTMLElement | null; ref.current?.showModal(); return () => opener?.focus?.(); }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="info-title">
      <article>
        <header><h2 id="info-title">{title}</h2><button type="button" className="soft" onClick={onClose} aria-label="Close">×</button></header>
        {children}
      </article>
    </dialog>
  );
}

/** Same-shape helper used by pages to open one dialog at a time. */
export type DialogSpec = { title: string; fields: Field[]; run: (d: Record<string, string>, f: FormData) => Promise<string | void>; extra?: ReactNode; submitLabel?: string };
