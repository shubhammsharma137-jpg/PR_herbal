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

## Deploy to production

Hostinger VPS with automatic HTTPS, deploy on merge, rollback and encrypted off-server backups: [docs/DEPLOY_HOSTINGER.md](docs/DEPLOY_HOSTINGER.md). Operations: [docs/RUNBOOK.md](docs/RUNBOOK.md).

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

Browser acceptance tests (Playwright) sign in as every role against the demo workspace. They need an **empty** database:

```bash
createdb crm_e2e && pnpm --filter @crm/web build
pnpm --filter @crm/e2e exec playwright install chromium   # once
pnpm --filter @crm/e2e test:e2e                           # E2E_DATABASE_URL overrides the default
```

Backups: `scripts/backup.sh`, `scripts/restore.sh` and `scripts/restore-drill.sh` (CI runs the drill on every PR). See [docs/RUNBOOK.md](docs/RUNBOOK.md) for operations.

## Guarantees enforced in the database

- Money is integer paise, never floating point.
- The `allocations` ledger, `audit` log and issued `invoices` are append-only, enforced by triggers. A reversal must exactly negate its original entry.
- Document references are unique per type and Indian financial year (`PR/EST/26-27/0001`, `INV/26-27/0001`).
- Every command runs in one SERIALIZABLE transaction with bounded retry, then returns 409 (matching legacy doc 09).

## Security

Session cookies are HttpOnly and SameSite=Lax, with 2-hour idle and 12-hour absolute expiry. Sessions are revoked on disable or password change. Mutations require a same-origin `Origin` and a per-session CSRF token. Sign-in is rate-limited and the account locks after 5 failures. Responses carry no-store and a strict CSP. Logs redact cookies and tokens.

## Migrating from the legacy CRM

1. Export the legacy D1 `state` JSON (the full object with `users`, `leads`, `customers` …). The role-projected `/api/export` file is not enough.
2. Create an empty database and run the import. It runs migrations, then writes everything in one transaction:

   ```bash
   DATABASE_URL=postgres://… pnpm --filter @crm/api import:legacy legacy-state.json --reports-from=2026-12-15
   ```

   In the Docker image the same tool is `node dist/db/import-legacy.js /data/legacy-state.json --reports-from=…` (mount the file).
   `--reports-from` is the cutover date from which imported Sales users must file daily reports, so the migration window doesn't lock them out.
3. Legacy ids, serials and earlier references are kept. Records that predate document serials get one, in the legacy order, with the old `#id` kept as the previous reference. Confirmed jobs get Designing numbers. Ledger and audit triggers stay on, so a malformed reversal aborts the whole import.
4. Imported users have no passwords (legacy hosted identities can't be carried over). Set `CRM_OWNER_EMAIL` to an imported Admin email and `CRM_OWNER_PASSWORD` to a temporary password, then start the app. That Admin signs in, must change the password, and resets the others' passwords from Security. This recovery never creates an account and never overwrites an existing password.

## Delivery plan

See [docs/ROADMAP.md](docs/ROADMAP.md).
