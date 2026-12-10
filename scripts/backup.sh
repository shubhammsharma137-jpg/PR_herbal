#!/usr/bin/env bash
# Logical backup of the CRM database (custom format, compressed, includes triggers and counters).
#   scripts/backup.sh <database-url> [output-dir]
# Writes <output-dir>/crm-<UTC timestamp>.dump and a .sha256 next to it. Keep copies off the host.
set -euo pipefail
url="${1:?database url required}"; out="${2:-backups}"
mkdir -p "$out"
file="$out/crm-$(date -u +%Y%m%dT%H%M%SZ).dump"
"$(dirname "$0")/pg.sh" pg_dump --format=custom --compress=9 --no-owner --no-privileges --file="$file" "$url"
sha256sum "$file" > "$file.sha256"
echo "$file"
