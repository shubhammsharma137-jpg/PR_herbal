/** Thin client for the CRM API. Errors surface the server's `{error}` text (doc 03 shared interaction). */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

let csrf = '';
export const setCsrf = (token: string) => { csrf = token; };

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin', ...init });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: 'Unable to reach the workspace' }));
    throw new ApiError(body.error ?? 'Unable to reach the workspace', res.status);
  }
  return res.json() as Promise<T>;
}

const post = <T>(path: string, body: unknown) => call<T>(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(body),
});

export interface Me { id: number; name: string; email: string; role: string; active: boolean }
export interface Notice { id: number; text: string; at: string }
export interface UserRow extends Me {}
export interface AuditRow { id: number; actorId: number | null; event: string; target: number | null; detail: string; createdAt: string }
export interface Lead {
  id: number; serial: string; previousReference: string | null; name: string; customerName: string; companyName: string;
  phone: string | null; email: string; source: string; externalId: string | null; ownerId: number | null; stage: string;
  activityAt: string; followup: string | null; recalled: boolean; recallReason: string | null; productRequirement: string;
  needsProductRequirement: boolean; enquiry: Record<string, string> | null; createdAt: string;
}
export interface CallRequest { id: number; serial: string; leadId: number; createdAt: string }
export interface Salesperson { id: number; name: string; active: boolean }
export interface Contact { id: number; name: string; phone: string; active: boolean }
export interface Customer { paymentTotals?: { verified: number; pending: number; credit: number }; dues?: number; id: number; serial: string; previousReference: string | null; name: string; phone: string; email: string; ownerId: number | null; billing: string; gstin: string; contacts: Contact[]; addresses: string[] }
export interface Product { id: number; name: string; status: string; category: string | null; packingSize: number | null; strengthMg: number | null; bottleId: number | null; boxId: number | null; boxType: string | null; reason: string }
export interface Packaging { id: number; name: string; kind: 'Bottle' | 'Box' }
export interface Price { id: number; productId: number; bottleId: number | null; boxId: number | null; fromQty: number; floor: number; suggested: number | null; weighted: number | null }
export interface DocLine { productId: number; productName: string; bottleId: number | null; bottleName: string | null; boxId: number | null; boxName: string | null; hsn: string; unit: string; quantity: number; rate: number; discount: number; base: number; tax: number; taxBps: number; total: number; description: string }
export interface DocDetails { buyerName?: string; billing?: string; shipping?: string; gstin?: string; contact?: string; placeOfSupply?: string; terms?: string }
export interface Estimate { id: number; serial: string; previousReference: string | null; customerId: number; salespersonId: number | null; status: 'Draft' | 'Final'; total: number; details: DocDetails; createdAt: string; lines: DocLine[] }
export interface Party { name: string; reference: string; gstin: string; placeOfSupply: string; salespersonName: string }
export interface OrderItem { productName: string; bottleName: string | null; boxName: string | null; quantity: number; description?: string }
export interface StockRow { id: number; name: string; unit: string; available: number }
/** Department roles receive a reduced projection: fields outside it are absent (doc 12). */
export interface Order { ready?: boolean; items?: OrderItem[]; clientName?: string; salespersonName?: string; id: number; serial: string; previousReference: string | null; estimateId: number; customerId: number; salespersonId: number | null; total: number; status: string; production: string; design: string; designSerial: string | null; holdReason: string; paid: number; party: Party; createdAt: string }
export interface Allocation { id: number; receiptId: number; invoiceId: number | null; orderId: number | null; amount: number; reversalOf: number | null }
export interface Receipt { id: number; serial: string; previousReference: string | null; customerId: number; orderId: number | null; amount: number; reference: string; mode: string; date: string; remark: string; status: string; recordedBy: number; reviewReason: string | null; reversalReason: string | null; allocations: Allocation[] }
export interface DispatchRemark { id: number; remark: string; at: string; by: string }
export interface DispatchRow { id: number; serial: string; orderId: number; courier: string; awb: string; date: string; override?: string | null; remarks?: DispatchRemark[] }
export interface Invoice { lines?: DocLine[]; id: number; serial: string; previousReference: string | null; orderId: number | null; customerId: number; salespersonId: number | null; total: number; due: number; details: DocDetails; createdAt: string }
export interface Leave { id: number; serial: string; userId: number; start: string; end: string; status: 'Pending' | 'Approved' | 'Rejected'; reason: string }
export interface Report { id: number; serial: string; userId: number; date: string; summary: string; pending: string; counts: Record<string, number> }
export interface WorkspaceState {
  me: Me; modules: string[]; gate: string | null; csrf: string; mustChangePassword: boolean;
  notifications: Notice[]; users?: UserRow[]; audit?: AuditRow[]; stages?: string[];
  leads?: Lead[]; recalled?: Lead[]; callRequests?: CallRequest[]; salespeople?: Salesperson[];
  customers?: Customer[]; documentCustomers?: { id: number; name: string }[]; estimates?: Estimate[]; orders?: Order[]; receipts?: Receipt[]; invoices?: Invoice[];
  company?: Company;
  stock?: StockRow[]; dispatches?: DispatchRow[]; leaves?: Leave[]; reports?: Report[];
  products?: Product[]; packaging?: Packaging[]; prices?: Price[]; boxTypes?: string[];
  productCategories?: Record<string, { unit: string; sizes: number[]; strength?: boolean }>;
}

/** POST /api/export and save the attachment (Admin). */
async function download(body: Record<string, unknown>) {
  const res = await fetch('/api/export', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(body) });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Export failed' }));
    throw new ApiError(err.error ?? 'Export failed', res.status);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'export';
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

export interface Company { name: string; address: string; gstin: string; stateCode: string; phone: string; email: string; bank: string; footer: string }

export const api = {
  download,
  authConfig: () => call<{ password: boolean; oidc: boolean }>('/api/auth/config'),
  login: (email: string, password: string) => post<{ csrf: string; mustChangePassword: boolean }>('/api/auth/login', { email, password }),
  logout: () => post<{ ok: true }>('/api/auth/logout', {}),
  changePassword: (current: string, next: string) => post<{ csrf: string }>('/api/auth/password', { current, next }),
  state: async () => { const s = await call<WorkspaceState>('/api/state'); setCsrf(s.csrf); return s; },
  indiaMart: () => call<{ webhook: string | null; received: number; lastReceived: string | null }>('/api/integrations/indiamart'),
  command: <T = { id?: number; ok?: boolean }>(action: string, data: Record<string, unknown> = {}) => post<T>('/api/command', { action, data }),
};
