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
export interface WorkspaceState {
  me: Me; modules: string[]; gate: string | null; csrf: string; mustChangePassword: boolean;
  notifications: Notice[]; users?: UserRow[]; audit?: AuditRow[]; stages?: string[];
  leads?: Lead[]; recalled?: Lead[]; callRequests?: CallRequest[]; salespeople?: Salesperson[];
}

export const api = {
  authConfig: () => call<{ password: boolean; oidc: boolean }>('/api/auth/config'),
  login: (email: string, password: string) => post<{ csrf: string; mustChangePassword: boolean }>('/api/auth/login', { email, password }),
  logout: () => post<{ ok: true }>('/api/auth/logout', {}),
  changePassword: (current: string, next: string) => post<{ csrf: string }>('/api/auth/password', { current, next }),
  state: async () => { const s = await call<WorkspaceState>('/api/state'); setCsrf(s.csrf); return s; },
  indiaMart: () => call<{ webhook: string | null; received: number; lastReceived: string | null }>('/api/integrations/indiamart'),
  command: <T = { id?: number; ok?: boolean }>(action: string, data: Record<string, unknown> = {}) => post<T>('/api/command', { action, data }),
};
