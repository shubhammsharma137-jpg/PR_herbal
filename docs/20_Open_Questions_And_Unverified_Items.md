# Open questions and evidence requests

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

| Priority | Classification | Missing evidence or approval | What to provide |
|---|---|---|---|
| P0 | UNVERIFIED | Live role-specific workflows and active stage configuration | Redacted read-only recordings/screenshots of each role, including blank/filled screens, modal errors, reports and Security. Do not send credentials, cookies or OTPs. |
| P0 | UNVERIFIED | Production schema contents, data integrity, entity counts and balances | Sanitized full approved backup or schema-shaped fixture; counts and balances by module, no original PII. Export projection alone is insufficient. |
| P0 | UNVERIFIED | Actual deployed IndiaMART and background-job health | Redacted integration page and successful delivery/timestamp examples; redacted scheduler status and last runs. |
| P1 | UNVERIFIED | Print parity | Redacted PDFs emitted by the live CRM for an estimate and invoice with packaging, taxes, terms and multi-page example. |
| P1 | UNVERIFIED | Pending product scope | Confirm whether invoice correction/credit notes, cancellations, AWB attachments, bulk transfers, inventory sync, APK, WhatsApp Business API and AI call summaries are rebuild scope or later phases. |
| P1 | UNVERIFIED | Independent hosting and security objectives | Approved IdP, authorized roles, uptime, RPO/RTO, backups and retention. |

**Known variances.** Workday is Mon–Sat in source. Current payment/production flow applies unapplied credit under certain commands and may allocate part of a receipt to older invoices; verified status alone never guarantees new-order advance. Non-admin PDF/download restrictions apply even if a row is visible. The sales person assigned to a document can differ from account owner in authorized flows. Official Dispatch entry is finance; dedicated Dispatch role only sees projected data. Approved leave prevents round-robin assignment but preserves current ownership. Initial requirements mention Excel and native/official provider capabilities beyond the source-confirmed CSV and link flows.
