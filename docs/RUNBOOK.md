# Operations runbook

For whoever runs the P R Herbal CRM in production. Commands assume the repository checkout and a PostgreSQL 16 database.

## 1. Deploy

**Production on the Hostinger VPS is automated: see [DEPLOY_HOSTINGER.md](DEPLOY_HOSTINGER.md)** (one-time setup, Deploy and Ops workflows, rollback, off-server backups). The rest of this section is the general reference for any host.

1. Build the image: `docker build -t pr-herbal-crm:<version> .` (CI builds it on every PR).
2. Required environment (the app refuses to start without valid values):

   | Variable | Notes |
   |---|---|
   | `APP_ORIGIN` | Public URL, must be `https://` in production. Cookies and CSRF checks are bound to it. |
   | `DATABASE_URL` | PostgreSQL 16. Use a role that owns the schema; migrations run on start. |
   | `SESSION_SECRET` | 32+ random characters (`openssl rand -base64 48`). Rotating it signs everyone out. |
   | `CRM_OWNER_EMAIL`, `CRM_OWNER_PASSWORD` | First start: creates the owner Admin. Later: recovery only (section 5). |
   | `OIDC_*` | Optional single sign-on (generic OIDC with PKCE). Password sign-in keeps working. |
   | `INDIAMART_WEBHOOK_TOKEN` | Optional. 64 hex characters. Admin › Leads › IndiaMART setup shows the push URL. |
   | `LOGIN_RATE_LIMIT` | Sign-in attempts per IP per minute (default 10). |
   | `LOG_LEVEL` | `info` by default. Logs are JSON on stdout. Cookies and tokens are redacted. |
   | `DB_POOL_MAX` | Connections per instance (default 10). |

3. Put it behind TLS (reverse proxy or platform load balancer) and forward `X-Forwarded-For`.
4. Health check: `GET /api/health` returns `{"ok":true}` when the database answers. The image has a built-in `HEALTHCHECK`.
5. Several instances are safe. Commands are SERIALIZABLE with retry, and the scheduler takes a PostgreSQL advisory lock, so only one instance runs the jobs each minute.

## 2. Scheduled jobs (IST)

They run every minute inside the app and are idempotent:
- Lead inactivity warning at 25 days and recall at 30 days
- 17:30 daily report reminders
- 18:00 missing-reports and overdue follow-up notices
- 19:00 sales performance summary

If the app is down at those times, the notices go out on the next minute it runs that day.

## 3. Backups

- **Nightly** logical backup, kept at least 30 days, with at least one copy off the host:

  ```bash
  scripts/backup.sh "$DATABASE_URL" /var/backups/crm    # writes crm-<UTC>.dump + .sha256
  ```

- Also take managed-database snapshots or point-in-time recovery (PITR) if your provider offers them. RPO/RTO targets are an open owner decision (doc 20). With nightly dumps alone, RPO is 24 hours.
- **Monthly restore drill** (CI also runs it on every PR):

  ```bash
  scripts/restore-drill.sh "$DATABASE_URL" postgres://…/crm_restore_drill
  ```

  It restores into a scratch database, compares row counts and money totals table by table, and checks that the ledger and audit triggers survived.

## 4. Restore after an incident

1. Stop the app (or scale to zero) so nothing writes.
2. Create an **empty** database and restore into it. `scripts/restore.sh` refuses a database that isn't empty and checks the checksum:

   ```bash
   createdb crm_restored
   scripts/restore.sh /var/backups/crm/crm-<UTC>.dump postgres://…/crm_restored
   ```

3. Point `DATABASE_URL` at the restored database and start the app. Migrations are idempotent.
4. Tell users which window of work must be re-entered (everything after the backup time).

## 5. Access recovery

- **Lost Admin password:** set `CRM_OWNER_EMAIL` to that Admin's email and `CRM_OWNER_PASSWORD` to a temporary password, then restart. This only works for an active Admin who has no password yet. Otherwise another Admin uses Security › Reset password. It never creates accounts or overwrites passwords.
- **Locked account** (5 failed sign-ins): it unlocks after 15 minutes, or an Admin resets the password.
- **Leaver:** Security › Disable. Their sessions are revoked immediately, and records stay attributed to them.

## 6. Data rules to know before touching the database by hand

- Never `UPDATE` or `DELETE` the `allocations`, `audit`, `invoices` or `invoice_lines` tables. Triggers refuse it by design. Correct money with `payment.reverse` (compensating entries) through the app.
- Money columns are integer paise.
- Document serials come from `document_counters`. Never insert serials by hand.

## 7. Legacy migration

See README › "Migrating from the legacy CRM". Rehearse the import on a copy, run the restore drill on the result, then cut over.

## 8. Troubleshooting

| Symptom | Likely cause | Action |
|---|---|---|
| 503 "Workspace service unavailable" | Database unreachable or an unexpected error | Check `/api/health`, database connectivity and logs (`CRM request failure` entries). |
| 409 "Workspace is busy" | Heavy contention on the same records | The client can retry. If it persists, check for long-running manual transactions. |
| 423 "Submit a missing daily report first" | A Sales user owes a past workday report | Expected. Approved leave exempts the day. |
| Users signed out unexpectedly | `SESSION_SECRET` rotated, the 12-hour absolute limit, or the user was disabled | Expected behaviour. |
