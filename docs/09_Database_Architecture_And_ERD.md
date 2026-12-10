# Database architecture and ERD

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED.** One D1 table `workspace(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL CHECK(json_valid(body)))`. The records in 10 are logical JSON entities. Existing FK checks are in app code. Optimistic compare-and-swap serializes mutations, at most ten attempts, with 409 after exhaustion and 507 at the configured 1,800,000-byte boundary. SQL migration source is `drizzle/0001_workspace.sql`; persistence in `worker/server.js:1–18`.

```mermaid
erDiagram
  LEAD o{--o| CUSTOMER : converts_to
  CUSTOMER ||--o{ ESTIMATE : requests
  ESTIMATE ||--|{ LINE_ITEM : contains
  ESTIMATE ||--o| SALES_ORDER : opens
  SALES_ORDER o|--o| INVOICE : produces
  SALES_ORDER ||--o| DISPATCH : ships
```

```mermaid
erDiagram
  CUSTOMER ||--o{ RECEIPT : pays
  RECEIPT ||--o{ ALLOCATION : funds
  INVOICE o|--o{ ALLOCATION : receives
  SALES_ORDER o|--o{ ALLOCATION : receives
  USER ||--o{ CUSTOMER : owns
```

**RECOMMENDED.** Load a secured physical export into staging, retain internal IDs and separate display references, reconstruct counters by type and FY, preserve source order and nullable FKs, then insert constraints and reconcile. Use signed append-only ledger entries with reversal pointer, unique external lead ID where present, unique estimate/order and non-null order/invoice pairs, unique user/date report and user/key notification, references unique per type/FY, and indexed assignment/status/date lookups. Use referential restrictions for issued documents and account deactivation. Avoid cascades into ledger/history. Validate every document and receipt balance independently and compare sums by customer/currency and selected historical snapshots. The Admin workspace JSON is a projection and is inadequate as the sole migration source.
