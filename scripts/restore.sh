#!/usr/bin/env bash
# Restore a backup into an EMPTY target database (never over a live one).
#   scripts/restore.sh <backup.dump> <target-database-url>
set -euo pipefail
file="${1:?backup file required}"; url="${2:?target database url required}"
if [[ -f "$file.sha256" ]]; then sha256sum --check --status "$file.sha256" || { echo "Checksum mismatch for $file" >&2; exit 1; }; fi
tables=$("$(dirname "$0")/pg.sh" psql "$url" -tAc "select count(*) from information_schema.tables where table_schema='public'")
if [[ "$tables" != "0" ]]; then echo "Target database is not empty ($tables tables); refusing to restore" >&2; exit 1; fi
"$(dirname "$0")/pg.sh" pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$url" "$file"
echo "Restored $file"
