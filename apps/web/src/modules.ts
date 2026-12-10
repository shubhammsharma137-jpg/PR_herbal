/** Navigation glyphs and page descriptions from doc 03 (`icons`, `descriptions`). */
export const ICONS: Record<string, string> = {
  Overview: '⌂', Leads: '◉', 'Recalled Leads': '↺', 'Follow-ups': '◷', Customers: '▣', Estimates: '≡', Orders: '▤',
  Designing: '◇', Production: '⚙', Payments: '₹', Invoices: '▧', Dispatch: '▱', Masters: '▦', Reports: '▥',
  Leave: '◫', Notifications: '●', Security: '◎',
};
export const DESCRIPTIONS: Record<string, string> = {
  Leads: 'Manage enquiries, owners and sales activity.', 'Recalled Leads': 'Review enquiries recalled after 30 days of inactivity.',
  'Follow-ups': 'Track scheduled and overdue customer conversations.', Customers: 'Customer accounts, contact history and outstanding balances.',
  Estimates: 'Draft and finalize product quotations.', Orders: 'Track approvals and the handoff to each department.',
  Designing: 'Track artwork and label handoffs.', Production: 'Manage start approvals, holds and completion.',
  Payments: 'Record receipts and review verified allocations.', Invoices: 'View finalized invoice snapshots and open balances.',
  Dispatch: 'Track courier details and customer delivery.', Masters: 'Manage approved products, packaging and pricing rules.',
  Reports: 'Review daily sales work and outstanding tasks.', Leave: 'Manage Sales availability and approved time off.',
  Notifications: 'Review reminders and operational updates.', Security: 'Manage CRM membership, exports and audit history.',
};
export const slug = (module: string) => '/' + module.toLowerCase().replace(/[^a-z]+/g, '-');
