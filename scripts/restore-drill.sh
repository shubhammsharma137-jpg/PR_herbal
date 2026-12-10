#!/usr/bin/env bash
# Backup/restore drill (doc 18 "backup restore equivalence"): back up SOURCE, restore into a
# scratch DRILL database, and compare row counts and ledger/document checksums table by table.
#   scripts/restore-drill.sh <source-url> <drill-url>
# The drill database is dropped and recreated; never point it at a database you need.
set -euo pipefail
src="${1:?source url}"; drill="${2:?drill url}"
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
drill_db="${drill##*/}"; admin_url="${drill%/*}/postgres"
"$here/pg.sh" psql "$admin_url" -qc "drop database if exists \"$drill_db\"" -c "create database \"$drill_db\""
file="$("$here/backup.sh" "$src" "$tmp" | tail -1)"
"$here/restore.sh" "$file" "$drill"

fingerprint() {
  "$here/pg.sh" psql "$1" -tA <<'SQL'
select string_agg(t || '=' || n, ' ' order by t) from (
  select 'users' t, count(*)::text n from users union all
  select 'leads', count(*)::text from leads union all
  select 'customers', count(*)::text from customers union all
  select 'estimates', count(*)::text from estimates union all
  select 'estimate_lines', count(*)::text from estimate_lines union all
  select 'orders', count(*)::text from orders union all
  select 'invoices', count(*) || ':' || coalesce(sum(total), 0) from invoices union all
  select 'invoice_lines', count(*)::text from invoice_lines union all
  select 'receipts', count(*) || ':' || coalesce(sum(amount), 0) from receipts union all
  select 'allocations', count(*) || ':' || coalesce(sum(amount), 0) from allocations union all
  select 'dispatches', count(*)::text from dispatches union all
  select 'audit', count(*) || ':' || coalesce(max(id), 0) from audit union all
  select 'document_counters', coalesce(string_agg(series || fiscal_year || value, ',' order by series, fiscal_year), '') from document_counters
) x;
SQL
}
a="$(fingerprint "$src")"; b="$(fingerprint "$drill")"
echo "source: $a"; echo "drill:  $b"
[[ "$a" == "$b" ]] || { echo "Restore drill FAILED: data differs" >&2; exit 1; }
# Invariants survive the restore: the append-only ledger still refuses edits.
if "$here/pg.sh" psql "$drill" -qc "update allocations set amount = amount where false; delete from audit where id = (select min(id) from audit)" 2>/dev/null; then
  echo "Restore drill FAILED: audit trigger missing after restore" >&2; exit 1
fi
echo "Restore drill passed"
