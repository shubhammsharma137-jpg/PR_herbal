# Independent technical architecture

Evidence baseline: Sites project version 23, source commit `758aa5c433f96db4cda280418c5432ba6655f1b6`. Paths refer to that revision. Production data and secrets are excluded.

**SOURCE-CONFIRMED.** The existing dependencies are browser vanilla JS/CSS, Cloudflare Worker ESM, D1 aggregate SQLite storage, Sites-managed identity and static build embedding, and a Node local harness. Existing server and renderer are compact enough to preserve as behavioral oracles. `build.mjs`, `local.mjs`, `backup.mjs` and `.openai/hosting.json` describe the current architecture.

**RECOMMENDED.** JS/TypeScript web and Node API let the team preserve useful logic and test examples. PostgreSQL gives transactional multi-row writes and indexed scope queries for ledger and reports. OIDC isolates authentication from the CRM. S3-compatible private object storage is appropriate for future authorized attachments. Use a scheduler/outbox backed by PostgreSQL before adding a separate queue service. Keep browser/server on a single origin with TLS and separate connector ingress controls. Android is an independent phase after provider scope is confirmed.

```mermaid
flowchart TD
  W["Browser CRM"] --> A["CRM API"]
  A --> I["Independent OIDC provider"]
  A --> P["PostgreSQL"]
  J["Scheduler and jobs"] --> P
  A --> S["Private object storage"]
```
