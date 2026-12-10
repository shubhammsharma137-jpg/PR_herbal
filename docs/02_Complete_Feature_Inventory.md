# Complete feature inventory

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

| Screen / feature | Visible roles | Content and actions | Evidence |
|---|---|---|---|
| Overview | Admin, Sales, Accounts, Designing, Production | Role-scoped metrics, latest notices and order workflow. Admin and Sales can add lead. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Leads | Admin, Sales | Expandable sidebar with All leads and configurable stages. Add lead, product requirement, log activity, direct dialer and WhatsApp where valid, estimate. Admin imports CSV and assigns. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Recalled Leads | Admin | Separate admin queue with inactivity reason and reassign. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Follow-ups | Admin, Sales | Overdue, today, upcoming and pending call sections. Record completion or reschedule. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Customers | Admin, Sales, Accounts | Add customer; contact/address history; balances and payment modal; account reassignment where allowed. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Estimates | Admin, Sales | Saved list; standalone or lead-based workspace; customer search, document details, line grid, terms, draft/finalization, repeat and Admin quotation export. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Orders | Admin, Sales, Accounts | Open from final estimate; confirm, apply credit, approve production, issue invoice, record dispatch or track delivery per state. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Designing | Admin, Designing | Confirmed artwork queue with job number, order reference, client/salesperson and safe party details; progress label workflow. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Production | Admin, Production | Confirmed queue uses order reference; client and salesperson names, line instructions and status; separate Stock on hand. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Payments | Admin, Sales, Accounts | Record receipts against customer or order; reviewer approval/rejection and reasoned reversal. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Invoices | Admin, Sales, Accounts | Issue from finished production or direct customer; list total/due and Admin PDF. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Dispatch | Admin, Sales, Accounts, Dispatch | Read-only Dispatch-role projection with courier and tracking; finance records shipment; Sales remarks and authorized delivery confirmation. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Masters | Admin, Sales, Accounts | Product variants, approvals, packaging, pricing tiers and lead stages. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Reports | Admin, Sales | Daily Sales work summaries and audit-derived counts; prior workday gate. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Leave | Admin, Sales | Sales request; Admin marks or approves/rejects. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Notifications | all six roles | Per-user inbox and recent overview notices. | SOURCE-CONFIRMED · `web/app.js:447–603` |
| Security | Admin | Users, activate/disable, audit and Admin exports; IndiaMART configuration is surfaced via Leads. | SOURCE-CONFIRMED · `web/app.js:447–603` |
 
**SOURCE-CONFIRMED.** Lead submenus default to All leads, New Lead, Connected, Details Shared, Estimate Created, Quotation Sent, Negotiation & Doubts, Order Confirmation, Not Connected, Follow-up. Stages are configurable, so production labels may differ. Details Shared is a stage filter. Security is the user administration entry. A distinct Settings module is not present in the sidebar source. Sign-in, membership denied, gate, loading and toast are shared shell states.

The screen and action appendix in 03 is the catalogue for conditional rendering. Android and attachment flows are tracked in 20.
