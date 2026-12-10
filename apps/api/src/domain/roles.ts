export const ROLES = ['Admin', 'Sales', 'Accounts', 'Designing', 'Production', 'Dispatch'] as const;
export type Role = (typeof ROLES)[number];

export interface Actor { id: number; name: string; email: string; role: Role; active: boolean; reportFrom: string | null }

/** Sidebar modules per role (doc 03, `modules`). */
export const MODULES: Record<Role, string[]> = {
  Admin: ['Overview', 'Leads', 'Recalled Leads', 'Follow-ups', 'Customers', 'Estimates', 'Orders', 'Designing', 'Production', 'Payments', 'Invoices', 'Dispatch', 'Masters', 'Reports', 'Leave', 'Notifications', 'Security'],
  Sales: ['Overview', 'Leads', 'Follow-ups', 'Customers', 'Estimates', 'Orders', 'Payments', 'Invoices', 'Dispatch', 'Masters', 'Reports', 'Leave', 'Notifications'],
  Accounts: ['Overview', 'Customers', 'Orders', 'Payments', 'Invoices', 'Dispatch', 'Masters', 'Notifications'],
  Designing: ['Overview', 'Designing', 'Notifications'],
  Production: ['Overview', 'Production', 'Notifications'],
  Dispatch: ['Dispatch', 'Notifications'],
};

export const DEFAULT_STAGES = ['New Lead', 'Connected', 'Details Shared', 'Estimate Created', 'Quotation Sent', 'Negotiation & Doubts', 'Order Confirmation', 'Not Connected', 'Follow-up'];
