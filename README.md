# P R Herbal CRM

An independent, production-grade rebuild of the P R Herbal operations CRM. It covers the full chain from lead to quotation, order, design, production, invoice, dispatch and delivery, with a verified-payment ledger.

The specification lives in [`docs/`](docs/), the reconstruction package from 6 December 2026. Start with `docs/README.md`. Server rules in `docs/08_Status_And_Validation_Engine.md` are authoritative.

## Stack

| Layer | Choice | Why (doc 16) |
|---|---|---|
| Web | React 19, Vite, TypeScript, TanStack Query | Role-dependent SPA, brand CSS reused verbatim from doc 05 |
| API | Node 22, Fastify 5, TypeScript, Zod | Preserves legacy command semantics (`POST /api/command {action,data}`) |
| Data | PostgreSQL 16 + Drizzle ORM | Transactional multi-row writes, append-only ledger and audit, indexed scope queries |
| Auth | Argon2id passwords with lockout, plus generic OIDC (PKCE) | Independent identity; CRM membership stays in the CRM |
| Jobs | pg-boss (PostgreSQL-backed) | IST scheduled duties without a separate queue |

## Run locally

```bash
cp .env.example .env              # fill in SESSION_SECRET, CRM_OWNER_EMAIL, CRM_OWNER_PASSWORD
pnpm install
pnpm db:migrate
pnpm dev                          # API on :3000, web on http://localhost:5173
```

On first start against an empty database, the owner Admin is created from `CRM_OWNER_*`. They are asked to change the temporary password on first sign-in.

To preview with sample data (fictional people and leads, never in production):

```bash
pnpm --filter @crm/api seed:demo   # then sign in as admin@demo.test / demo-password-123
```

Or run everything in containers: `docker compose up --build`, then open http://localhost:3000.

## Test

```bash
createdb crm_test                 # or set TEST_DATABASE_URL
pnpm test                         # runs against real PostgreSQL with real migrations
pnpm typecheck && pnpm build
```

## Guarantees enforced in the database

- Money is integer paise, never floating point.
- The `allocations` ledger, `audit` log and issued `invoices` are append-only, enforced by triggers. A reversal must exactly negate its original entry.
- Document references are unique per type and Indian financial year (`PR/EST/26-27/0001`, `INV/26-27/0001`).
- Every command runs in one SERIALIZABLE transaction with bounded retry, then returns 409 (matching legacy doc 09).

## Security

Session cookies are HttpOnly and SameSite=Lax, with 2-hour idle and 12-hour absolute expiry. Sessions are revoked on disable or password change. Mutations require a same-origin `Origin` and a per-session CSRF token. Sign-in is rate-limited and the account locks after 5 failures. Responses carry no-store and a strict CSP. Logs redact cookies and tokens.

## Delivery plan

See [docs/ROADMAP.md](docs/ROADMAP.md).
