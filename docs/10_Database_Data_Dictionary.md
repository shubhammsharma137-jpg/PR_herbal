# Database data dictionary

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED · domain.js.** All collections initialize empty, with global sequence and assignment cursor initialized to zero, stage defaults initialized in code, and persisted document counter map initialized on demand. Common internal id is a positive integer from the shared sequence. Document records have string serial and optional previousReference. `at`, `created` and timestamp strings are generally ISO UTC; business dates use YYYY-MM-DD and the IST calendar. Financial values are integer paise; quantity and basis points are integers. Names, descriptions, remarks, state labels and references are strings. Flags are booleans. IDs are numeric references. Missing optional keys and explicit null both occur across legacy records. Existing app-level required fields and defaults are shown in document 08. The physical DB defines no per-entity indexes or FKs.

| Collection | Logical fields (apart from id/common refs) | Relationships and semantics |
|---|---|---|
| users | name, email, identity, role, active, reportFrom | Role scope and provider subject/email mapping; binds on first access. |
| leads | name, customerName, companyName, phone, email, source, externalId, owner, stage, activityAt, created, followup, customer, converted, recalled, recallReason, productRequirement, needsProductRequirement, enquiry | Owner user and optional customer; qualifying activity timestamp is numeric epoch. |
| customers | name, phone, email, owner, contacts[], addresses[], billing, gstin, at | Customer owns nested history; owner references Sales user. |
| estimates | customer, salesperson, status, lines[], total, details, at | Snapshot details plus line snapshots; nullable salesperson for legacy data. |
| orders | estimate, customer, salesperson, total, status, production, design, designSerial, startApproval, holdReason, at | One order per estimate; design state embedded. |
| receipts | customer, order, amount, reference, mode, date, remark, status, by, at, reviewer, reviewAt, reviewReason, reversalReason | Optional selected order; actor and reviewer reference users. |
| invoices | customer, order, salesperson, lines[], details, total, at | Nullable order supports direct billing. |
| allocations | receipt, invoice, order, amount, reversalOf | Signed paise, nullable document pointers; both null denotes credit. |
| products | name, status, category, packingSize, strengthMg, bottle, box, boxType | Optional packaging for legacy rows; configure enforced on new category variants. |
| packaging | name, kind | Referenced by product and line; bottle versus box. |
| prices | product, bottle, box, from, floor | Exact packaging with quantity tier and floor paise. |
| activities | lead, user, kind, remark, at | Named activity and contributing user. |
| leaves | user, start, end, status, reason, at | Sales user; date-only inclusive range. |
| reports | user, date, summary, pending, counts, at | Sales user and date uniqueness in app. |
| dispatches | order, courier, awb, date, override, remarks[], at | Order must qualify; preserve remark authors. |
| notifications | key, user, text, at | Dedup composite user/key. |
| audit | actor, event, target, at, detail | Actor nullable for jobs, polymorphic target. |
| sessions | array reserved | No demonstrated device-session implementation. |
| callRequests | user, lead, at, completed | Pending requests with lead and user scope. |
| stock | name, available, unit | Manual on-hand quantity represented in hundredths. |

Historical line snapshot stores product/name, bottle/name, box/name, HSN/SAC, unit, qty, rate, discount, base, tax amount/bps, total and description. Estimate/invoice document detail snapshots carry buyerName, billing, shipping, GSTIN, selected contact, place of supply and estimate terms where available. PDF render can fall back to customer data for missing legacy fields; characterize that fallback before making historical documents immutable. Independent normalized types and indexes are proposed in 09.
