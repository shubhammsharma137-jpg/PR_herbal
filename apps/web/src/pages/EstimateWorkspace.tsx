import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api, type Estimate, type WorkspaceState } from '../api';
import { toast } from '../components/toast';
import { money } from '../format';
import { lookups } from '../lookups';

const STANDARD_TERMS = '50% advance at the time of booking. Remaining 50% is payable at dispatch. Deposit payment in the company bank account.';
const COLUMNS = ['#', 'Product and packing', 'HSN / SAC', 'Description', 'Qty', 'Unit', 'Rate ₹', 'Discount ₹', 'Tax %', 'Tax ₹', 'Amount ₹', ''];
const paise = (v: string) => Math.round((Number(v) || 0) * 100);
const rupees = (v: number | null | undefined) => (v == null ? '' : (v / 100).toFixed(2));

interface Row { key: number; search: string; product: string; bottle: string; box: string; hsn: string; description: string; quantity: string; unit: string; rate: string; discount: string; tax: string }
let seq = 0;
const blank = (): Row => ({ key: ++seq, search: '', product: '', bottle: '', box: '', hsn: '', description: '', quantity: '1', unit: '', rate: '', discount: '0', tax: '0' });

/**
 * Estimate worksheet (doc 03 `estimateWorkspace`): customer search, buyer snapshot, line grid
 * with live BR-04 totals and BR-05 floor hints, terms, finalize. The server re-validates everything.
 */
export function EstimateWorkspace({ state, refresh, context, existing, onClose, invoice = false }: {
  state: WorkspaceState; refresh: () => Promise<unknown>; context: { customer?: number; lead?: number }; existing?: Estimate; onClose: () => void;
  /** Standalone invoice mode (doc 03 `estimateForm(…, invoice)`): issues `invoice.direct`. */
  invoice?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { productLabel, sellers } = lookups(state);
  const customers = state.customers ?? [];
  const lead = (state.leads ?? []).find((l) => l.id === context.lead);
  const fixed = Boolean(context.customer || context.lead || existing);
  const [customerId, setCustomerId] = useState<number | null>(existing?.customerId ?? context.customer ?? null);
  const [search, setSearch] = useState('');
  const account = customers.find((c) => c.id === customerId);
  const d = existing?.details ?? {};
  const [buyer, setBuyer] = useState({ billing: d.billing ?? account?.billing ?? '', shipping: d.shipping ?? '', gstin: d.gstin ?? account?.gstin ?? '', contact: d.contact ?? '', salesperson: String(existing?.salespersonId ?? '') });
  const [placeOfSupply, setPlace] = useState(d.placeOfSupply ?? '');
  const [terms, setTerms] = useState(d.terms ?? STANDARD_TERMS);
  const [finalize, setFinalize] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => existing?.lines.length ? existing.lines.map((l) => ({ ...blank(), product: String(l.productId), bottle: String(l.bottleId ?? ''), box: String(l.boxId ?? ''), hsn: l.hsn, description: l.description, quantity: String(l.quantity), unit: l.unit, rate: rupees(l.rate), discount: rupees(l.discount), tax: rupees(l.taxBps) })) : [blank()]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { const opener = document.activeElement as HTMLElement | null; ref.current?.showModal(); return () => opener?.focus?.(); }, []);
  useEffect(() => { if (!existing && account) setBuyer((b) => ({ ...b, billing: account.billing, gstin: account.gstin })); }, [customerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const products = (state.products ?? []).filter((p) => p.status !== 'Rejected');
  const phones = useMemo(() => {
    const list = (account?.contacts ?? []).filter((c) => c.active).map((c) => c.name + ' · ' + c.phone);
    const primary = account?.phone ?? lead?.phone;
    if (primary) list.unshift(primary);
    if (buyer.contact && !list.includes(buyer.contact)) list.push(buyer.contact);
    return list;
  }, [account, lead, buyer.contact]);

  const calc = rows.map((r) => {
    const qty = Number(r.quantity) || 0;
    const gross = qty * paise(r.rate), cut = paise(r.discount), base = gross - cut;
    const tax = Math.floor((base * paise(r.tax) + 5000) / 10000);
    const rule = (state.prices ?? []).filter((p) => p.productId === Number(r.product) && p.bottleId === (Number(r.bottle) || null) && p.boxId === (Number(r.box) || null) && p.fromQty <= qty).sort((a, b) => b.fromQty - a.fromQty)[0];
    const below = rule && base < rule.floor * qty;
    return { gross, cut, tax, amount: base + tax, rule, below };
  });
  const totals = calc.reduce((t, c) => ({ subtotal: t.subtotal + c.gross, discount: t.discount + c.cut, tax: t.tax + c.tax }), { subtotal: 0, discount: 0, tax: 0 });

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => {
    if (r.key !== key) return r;
    const next = { ...r, ...patch };
    if (patch.product !== undefined) { const p = products.find((x) => x.id === Number(patch.product)); next.bottle = String(p?.bottleId ?? ''); next.box = String(p?.boxId ?? ''); }
    return next;
  }));

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const lines = rows.map(({ product, bottle, box, hsn, description, quantity, unit, rate, discount, tax }) => ({ product, bottle: bottle || null, box: box || null, hsn, description, quantity, unit, rate, discount, tax }));
      if (invoice) await api.command('invoice.direct', { customer: customerId ?? context.customer, ...buyer, salesperson: buyer.salesperson || undefined, placeOfSupply, terms, lines });
      else await api.command('estimate.save', { ...context, id: existing?.id, customer: existing ? undefined : customerId ?? context.customer, ...buyer, salesperson: buyer.salesperson || undefined, placeOfSupply, terms, finalize, lines });
      await refresh();
      toast(invoice ? 'Invoice issued' : finalize ? 'Estimate finalized' : 'Estimate draft saved');
      onClose();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const dateLabel = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(existing ? new Date(existing.createdAt) : new Date());
  const filtered = customers.filter((c) => c.id === customerId || [c.name, c.phone].join(' ').toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <dialog id="dialog" className="estimate-workspace" ref={ref} onClose={onClose} aria-labelledby="est-title">
      <article>
        <header><h2 id="est-title">{invoice ? 'New invoice' : existing ? 'Edit estimate' : 'Create estimate'}</h2><button type="button" className="soft" onClick={onClose} aria-label="Close">×</button></header>
        <form onSubmit={submit}>
          <section className="quote-head">
            <div>
              <div id="quote-customer">
                {fixed ? <h3>{account?.name ?? lead?.name ?? 'Customer'}</h3> : <>
                  <label>Find customer by name or phone<input type="search" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
                  <label>Customer<select required value={customerId ?? ''} onChange={(e) => setCustomerId(Number(e.target.value) || null)}>
                    <option value="">Select customer</option>{filtered.map((c) => <option key={c.id} value={c.id}>{[c.name, c.phone].join(' · ')}</option>)}
                  </select></label>
                </>}
              </div>
              <div className="form-grid">
                <label>Billing address<textarea value={buyer.billing} onChange={(e) => setBuyer({ ...buyer, billing: e.target.value })} /></label>
                <label>Delivery address<textarea value={buyer.shipping} onChange={(e) => setBuyer({ ...buyer, shipping: e.target.value })} /></label>
                <label>GSTIN<input value={buyer.gstin} onChange={(e) => setBuyer({ ...buyer, gstin: e.target.value })} /></label>
                <label>Document contact<select value={buyer.contact} onChange={(e) => setBuyer({ ...buyer, contact: e.target.value })}><option value="">None</option>{phones.map((p) => <option key={p}>{p}</option>)}</select></label>
                {(invoice || state.me.role === 'Admin') && <label>Salesperson<select value={buyer.salesperson} onChange={(e) => setBuyer({ ...buyer, salesperson: e.target.value })}>
                  <option value="">Use customer’s assigned salesperson</option>{sellers.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>}
              </div>
            </div>
            <aside className="quote-meta">
              <dl><div><dt>{invoice ? 'Invoice no.' : 'Estimate no.'}</dt><dd>{existing?.serial ?? 'Assigned on save'}</dd></div><div><dt>Date</dt><dd>{dateLabel}</dd></div></dl>
              <label>Place of supply<input value={placeOfSupply} maxLength={80} placeholder="08-Rajasthan" onChange={(e) => setPlace(e.target.value)} /></label>
            </aside>
          </section>
          <section className="quote-items">
            <div className="quote-section-title"><h3>Line items</h3><button type="button" className="soft" onClick={() => rows.length < 100 && setRows([...rows, blank()])}>Add item</button></div>
            <div className="scroller">
              <table className="quote-grid">
                <thead><tr>{COLUMNS.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
                <tbody>{rows.map((r, i) => {
                  const c = calc[i]!;
                  const options = products.filter((p) => String(p.id) === r.product || productLabel(p).toLowerCase().includes(r.search.trim().toLowerCase()));
                  return (
                    <tr key={r.key} className="quote-line">
                      <td>{i + 1}</td>
                      <td>
                        <label>Search products<input type="search" value={r.search} onChange={(e) => update(r.key, { search: e.target.value })} /></label>
                        <label>Product<select required value={r.product} onChange={(e) => update(r.key, { product: e.target.value })}><option value="">Select product</option>{options.map((p) => <option key={p.id} value={p.id}>{productLabel(p)}</option>)}</select></label>
                        <label>Bottle<select value={r.bottle} onChange={(e) => update(r.key, { bottle: e.target.value })}><option value="">None</option>{(state.packaging ?? []).filter((p) => p.kind === 'Bottle').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                        <label>Box<select value={r.box} onChange={(e) => update(r.key, { box: e.target.value })}><option value="">None</option>{(state.packaging ?? []).filter((p) => p.kind === 'Box').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                        <small className={'price' + (c.below ? ' error' : '')}>{c.rule ? 'Minimum ' + money(c.rule.floor) + (c.rule.suggested != null || c.rule.weighted != null ? ' · Suggested ' + money(c.rule.suggested ?? c.rule.weighted) : '') : r.product ? 'No matching minimum price' : ''}</small>
                      </td>
                      <td><label>HSN / SAC<input value={r.hsn} inputMode="numeric" onChange={(e) => update(r.key, { hsn: e.target.value })} /></label></td>
                      <td><label>Description<textarea value={r.description} onChange={(e) => update(r.key, { description: e.target.value })} /></label></td>
                      <td><label>Quantity<input type="number" min={1} max={10000} required value={r.quantity} onChange={(e) => update(r.key, { quantity: e.target.value })} /></label></td>
                      <td><label>Unit<input value={r.unit} maxLength={10} onChange={(e) => update(r.key, { unit: e.target.value })} /></label></td>
                      <td><label>Rate<input inputMode="decimal" required value={r.rate} onChange={(e) => update(r.key, { rate: e.target.value })} /></label></td>
                      <td><label>Discount<input inputMode="decimal" value={r.discount} onChange={(e) => update(r.key, { discount: e.target.value })} /></label></td>
                      <td><label>Tax rate<input inputMode="decimal" value={r.tax} onChange={(e) => update(r.key, { tax: e.target.value })} /></label></td>
                      <td className="quote-tax">{money(c.tax)}</td>
                      <td className="quote-amount">{money(c.amount)}</td>
                      <td><button type="button" className="soft" aria-label="Remove item" onClick={() => setRows(rows.length > 1 ? rows.filter((x) => x.key !== r.key) : [blank()])}>×</button></td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          </section>
          <section className="quote-bottom">
            <div>
              <label>Terms and conditions<textarea maxLength={500} value={terms} onChange={(e) => setTerms(e.target.value)} /></label>
              {invoice ? <p>This issues a standalone invoice without a linked order. Issued invoices cannot be edited.</p>
                : <label><span><input type="checkbox" checked={finalize} onChange={(e) => setFinalize(e.target.checked)} /> Finalize estimate on save</span></label>}
            </div>
            <dl className="quote-totals">
              <div><dt>Subtotal</dt><dd>{money(totals.subtotal)}</dd></div><div><dt>Discount</dt><dd>{money(totals.discount)}</dd></div>
              <div><dt>Tax</dt><dd>{money(totals.tax)}</dd></div><div><dt>Total</dt><dd aria-live="polite">{money(totals.subtotal - totals.discount + totals.tax)}</dd></div>
            </dl>
          </section>
          <div className="form-footer"><button type="submit" disabled={busy}>{invoice ? 'Issue invoice' : 'Save estimate'}</button><span className="error" role="alert">{error}</span></div>
        </form>
      </article>
    </dialog>
  );
}
