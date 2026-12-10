# Requirements traceability

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

SOURCE-CONFIRMED mappings. T IDs refer to document 18. Text after the test IDs identifies a planned case where the automated suite does not demonstrate coverage. Action names with shortened repeated prefixes refer to full IDs in the API contract.

| ID | Screen | Workflow | Database | API | Test |
|---|---|---|---|---|---|
| M01 | Overview | dashboard/metrics | leads/orders/receipts/invoices | GET /api/state | verify actor scope and KPI arithmetic |
| M02 | Leads | lead intake | leads/activities | lead.add / lead.activity / lead.assign | T06 T07 T12 T20 T21 T23 |
| M03 | Recalled Leads | expiry | leads/audit | GET /api/state / lead.assign | T06; restore and role denial |
| M04 | Follow-ups | qualifying activity | leads/activities/callRequests | lead.activity / call.request | T06; schedule, completion and visual states |
| M05 | Customers | customer/receipt account | customers/receipts | customer.add / customer.assign / contact / address | T17 T18; address and contact persistence |
| M06 | Estimates | draft/final | estimates/products/prices | estimate.save / estimate.repeat / export | T05 T13 T17; editor and draft lifecycle |
| M07 | Orders | provisional/confirm | orders/allocations | order.open / order.confirm | T02 T11 T14 T18 |
| M08 | Designing | parallel design | orders | design.update | T03 T15 T19; allowed and denied transitions |
| M09 | Production | approval and work | orders/stock | production.approve / production.update | T02 T03 T18 |
| M10 | Payments | FIFO credit ledger | receipts/allocations | payment.record / review / applyCredit / reverse | T01 T11 T18; retry and rollback |
| M11 | Invoices | issue and download | invoices | invoice.direct / invoice.issue / export | T04 T09 T17; invoice visual baseline |
| M12 | Dispatch | fulfil and deliver | dispatches/orders | dispatch.record / remark / delivery.confirm | T04 T19; delivery and invalid states |
| M13 | Masters | variant and pricing | products/packaging/prices | product.add / configure / review / price.set | T05 T22; tier and dropdown edge |
| M14 | Reports | IST gate and submission | reports/audit | report.submit / GET /api/state | T08; 17:30/18:00/19:00 boundaries |
| M15 | Leave | leave decision | leaves | leave.request / mark / review | T07 T08; inclusive approved span |
| M16 | Notifications | reminders | notifications | GET /api/state | T06 T08; key dedup and role scope |
| M17 | Security | membership and audit | users/audit | user.create / toggle / export | T09 T10; role fixtures |

| Coverage item | Completion status | Evidence or missing proof |
|---|---|---|
| Sidebar and default stage submenu baseline | Fully documented | web/app.js roles, stages and navigation source |
| Forms, fields, modals, table columns and operations | Partially documented | Source catalogue included; no exhaustive live role-by-role walkthrough |
| Core state rules, calculations and logical storage | Fully documented for pinned source | Domain, Worker and migration with tests on primary controls |
| Active production stages, membership, records and balances | Not yet inspected | Authenticated access or redacted evidence needed |
| Estimate and invoice templates | Partially documented | Original A4 samples and generator; require actual finalized output comparison |
| IndiaMART and hosted unattended jobs | Partially documented | Server code tested; seller setup and scheduler execution unverified |
| Native Android, attachment downloads and separate Settings screen | Not applicable to confirmed current source | Original requirements remain unresolved for target scope |
| Live performance, security configuration, production migration and restore | Not yet inspected | Needs sanitized data/security evidence and staging rehearsal |
