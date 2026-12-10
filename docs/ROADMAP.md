# Delivery roadmap

Slices follow doc 21. Each slice links requirements (doc 19 IDs), entities, API actions and tests.

| Slice | Scope | Doc 19 IDs | Legacy tests to port | Status |
|---|---|---|---|---|
| 1 | Schema and migrations, ledger/audit invariants, serials, sign-in, sessions, roles, user admin, app shell, Docker, CI | M17, M16 (inbox) | T09 (export denial when exports land), T10 (owner bootstrap), T14 (serial counters) | Done (PR 1) |
| 2 | Leads: intake, dedup, assignment and round-robin, activities, follow-ups, stages, recall, CSV import, call requests | M02, M03, M04 | T06, T07, T12, T20, T21, T23 | Done (PR 2) |
| 3 | Customers, contacts and addresses, product/packaging/price masters, estimates (draft/final, price floors, repeat) | M05, M06, M13 | T05, T17, T22 | Done (PR 3) |
| 4 | Payments ledger (record/review/reverse/apply credit), orders (open/confirm) | M07, M10 | T01, T02, T11, T18 | Done (PR 4) |
| 5 | Designing and Production queues, stock, safe projections | M08, M09 | T03, T15, T19 | Done (PR 5) |
| 6 | Invoices (order and direct), dispatch, delivery | M11, M12 | T04 | Done (PR 6) |
| 7 | Daily reports and gate, leave, scheduled IST jobs and notifications | M14, M15, M16 | T08 | Done (PR 7) |
| 8a | Estimate/invoice A4 PDFs, company profile, Admin exports | M11 | T09, T13 | Done (PR 8) |
| 8b | Legacy data migration tooling (D1 JSON state → Postgres, serial back-fill) | M01 | T10, T15, T16 | Done (PR 9) |
| 9 | Hardening: Playwright role-by-role acceptance, API action matrix, concurrency, backup/restore drill, ops runbook | all | doc 18 recommended suite | **In review** |

## Deferred, per owner decision of 10 Dec 2026

Credit notes, cancellations, Android app, WhatsApp Business API and AI call summaries are a later phase (doc 20, P1).

## Open owner items (doc 20)

- Choice of sign-in provider (OIDC is generic; password sign-in works now).
- Redacted live screenshots per role, current lead-stage configuration, live estimate/invoice PDFs.
- Sanitized data export for migration; uptime, RPO/RTO and retention targets.
