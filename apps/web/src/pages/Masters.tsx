import { useState } from 'react';
import { api, type Product, type WorkspaceState } from '../api';
import { FormDialog, Pill, Table, type DialogSpec } from '../components/ui';
import { money } from '../format';
import { lookups } from '../lookups';

/** Product form whose fields depend on the chosen category (doc 03 `productForm`). */
function ProductForm({ state, product, onClose, refresh }: { state: WorkspaceState; product?: Product; onClose: () => void; refresh: () => Promise<unknown> }) {
  const categories = state.productCategories ?? {};
  const [category, setCategory] = useState(product?.category ?? '');
  const [boxType, setBoxType] = useState(product?.boxType ?? '');
  const options = categories[category];
  const packs = state.packaging ?? [];
  const sales = state.me.role === 'Sales';
  return (
    <FormDialog title={product ? 'Configure product' : sales ? 'Request product' : 'Add product'} fields={[]} onClose={onClose}
      onSubmit={async (d) => { await api.command(product ? 'product.configure' : 'product.add', { ...d, category, id: product?.id }); await refresh(); return sales && !product ? 'Product requested for approval' : 'Saved'; }}>
      <div className="form-grid">
        <label className="wide">Product category
          <select value={category} onChange={(e) => setCategory(e.target.value)} required>
            <option value="">Select category</option>{Object.keys(categories).map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        {options && <>
          <label>{category} name<input name="name" required defaultValue={product?.name} /></label>
          {options.strength && <label>{category} strength (mg)<input name="strengthMg" type="number" min={1} step={1} required list="strength-choices" defaultValue={product?.strengthMg ?? ''} />
            <datalist id="strength-choices">{[500, 800, 1000].map((v) => <option key={v} value={v} />)}</datalist></label>}
          <label>Packing size ({options.unit})<input name="packingSize" type="number" min={1} step={1} required list="size-choices" defaultValue={product?.packingSize ?? ''} />
            <datalist id="size-choices">{options.sizes.map((v) => <option key={v} value={v} />)}</datalist></label>
          <label>Bottle<select name="bottle" required defaultValue={product?.bottleId ?? ''}><option value="">Select bottle</option>{packs.filter((p) => p.kind === 'Bottle').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Box type<select name="boxType" required value={boxType} onChange={(e) => setBoxType(e.target.value)}><option value="">Select box type</option>{(state.boxTypes ?? []).map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>Box packaging (optional)<select name="box" disabled={boxType === 'No box'} defaultValue={product?.boxId ?? ''}><option value="">None</option>{packs.filter((p) => p.kind === 'Box').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        </>}
      </div>
    </FormDialog>
  );
}

export function Masters({ state, refresh }: { state: WorkspaceState; refresh: () => Promise<unknown> }) {
  const [filter, setFilter] = useState('');
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  const [productForm, setProductForm] = useState<{ product?: Product } | null>(null);
  const { pack, variant, productLabel, packChoices } = lookups(state);
  const finance = ['Admin', 'Accounts'].includes(state.me.role);
  const admin = state.me.role === 'Admin';
  const exec = async (action: string, data: Record<string, unknown>, notice?: string) => { await api.command(action, data); await refresh(); return notice; };
  const products = (state.products ?? []).filter((p) => !filter || (p.category ?? 'legacy') === filter);

  const priceTier = () => setDialog({
    title: 'Set price tier',
    fields: [
      { key: 'product', label: 'Product', required: true, choices: [['', 'Select product'], ...(state.products ?? []).filter((p) => p.status !== 'Rejected').map((p) => [p.id, productLabel(p)] as [number, string])] },
      { key: 'bottle', label: 'Bottle', choices: packChoices('Bottle') }, { key: 'box', label: 'Box', choices: packChoices('Box') },
      { key: 'from', label: 'Starting quantity', required: true, type: 'number', value: '1' },
      { key: 'floor', label: 'Minimum unit price (INR)', required: true }, { key: 'suggested', label: 'Optional suggested price (INR)' },
    ],
    run: (d) => exec('price.set', d, 'Price tier saved'),
  });

  return <>
    <Table title="Product variants" headers={['Product', 'Category', 'Strength / packing', 'Bottle', 'Box type', 'Box packaging', 'Status', 'Actions']} empty="No products in this category."
      actions={<>
        <label>Product category<select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All categories</option>{Object.keys(state.productCategories ?? {}).map((c) => <option key={c}>{c}</option>)}<option value="legacy">Uncategorized</option>
        </select></label>
        <button type="button" onClick={() => setProductForm({})}>{state.me.role === 'Sales' ? 'Request product' : 'Add product'}</button>
      </>}
      rows={products.map((p) => [p.name, p.category ?? 'Uncategorized', variant(p) || '—', pack(p.bottleId), p.boxType, pack(p.boxId), <Pill value={p.status} />,
        finance ? <div className="actions">
          <button type="button" className="soft" onClick={() => setProductForm({ product: p })}>Configure</button>
          {p.status === 'Pending' && <button type="button" className="soft" onClick={() => setDialog({ title: 'Approve new product', fields: [], run: () => exec('product.review', { id: p.id, approve: true }, 'Product approved') })}>Approve</button>}
          {p.status === 'Pending' && <button type="button" className="soft" onClick={() => setDialog({ title: 'Reject product', fields: [{ key: 'reason', label: 'Reason', required: true }], run: (d) => exec('product.review', { ...d, id: p.id, approve: false }, 'Product rejected') })}>Reject</button>}
        </div> : ''])} />
    <Table title="Packaging" headers={['Name', 'Type']} rows={(state.packaging ?? []).map((p) => [p.name, p.kind])}
      actions={admin && <button type="button" onClick={() => setDialog({ title: 'Add packaging', fields: [{ key: 'name', label: 'Name', required: true }, { key: 'kind', label: 'Packaging type', required: true, choices: [['Bottle', 'Bottle'], ['Box', 'Box']] }], run: (d) => exec('packaging.add', d) })}>Add packaging</button>} />
    <Table title="Pricing tiers" headers={['Product', 'Bottle', 'Box', 'From quantity', 'Minimum', 'Suggested']}
      rows={(state.prices ?? []).map((r) => [productLabel((state.products ?? []).find((p) => p.id === r.productId)), pack(r.bottleId), pack(r.boxId), r.fromQty, money(r.floor), money(r.suggested ?? r.weighted)])}
      actions={finance && <button type="button" onClick={priceTier}>Set price tier</button>} />
    {dialog && <FormDialog title={dialog.title} fields={dialog.fields} onSubmit={dialog.run} onClose={() => setDialog(null)} />}
    {productForm && <ProductForm state={state} product={productForm.product} refresh={refresh} onClose={() => setProductForm(null)} />}
  </>;
}
