import type { Packaging, Product, WorkspaceState } from './api';

/** Shared label helpers (doc 03 `productLabel`, `productVariant`, `assignedName`). */
export function lookups(state: WorkspaceState) {
  const packaging = state.packaging ?? [];
  const pack = (id: number | null | undefined) => packaging.find((p) => p.id === id)?.name;
  const variant = (p: Product) => {
    const c = p.category ? state.productCategories?.[p.category] : undefined;
    return c ? [p.strengthMg ? p.strengthMg + ' mg' : '', p.packingSize + ' ' + c.unit].filter(Boolean).join(' · ') : '';
  };
  const productLabel = (p: Product | undefined) => (!p ? '' : [p.name, variant(p), pack(p.bottleId), p.boxType === 'No box' ? '' : p.boxType, pack(p.boxId)].filter(Boolean).join(' · '));
  const people = new Map<number, string>([[state.me.id, state.me.name]]);
  for (const u of state.users ?? []) people.set(u.id, u.name);
  for (const u of state.salespeople ?? []) people.set(u.id, u.name);
  const person = (id: number | null | undefined) => (id == null ? 'Unassigned' : people.get(id) ?? '#' + id);
  const customers = [...(state.customers ?? []), ...(state.documentCustomers ?? [])];
  const customerName = (id: number) => customers.find((c) => c.id === id)?.name ?? '#' + id;
  const sellers = (state.salespeople ?? (state.users ?? []).filter((u) => u.role === 'Sales')).filter((u) => u.active).map((u) => [u.id, u.name] as [number, string]);
  const packChoices = (kind: Packaging['kind']): [string | number, string][] => [['', 'None'], ...packaging.filter((p) => p.kind === kind).map((p) => [p.id, p.name] as [number, string])];
  return { pack, variant, productLabel, person, customerName, sellers, packChoices };
}
