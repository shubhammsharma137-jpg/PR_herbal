#!/usr/bin/env bash
# Run a PostgreSQL 16 client tool (pg_dump, pg_restore, psql). Uses the local binary when its
# major version is 16+, otherwise the official image (set PG_DOCKER_IMAGE to force docker).
set -euo pipefail
tool="$1"; shift
if [[ -z "${PG_DOCKER_IMAGE:-}" ]] && command -v "$tool" >/dev/null && [[ "$("$tool" --version | grep -oE '[0-9]+' | head -1)" -ge 16 ]]; then
  exec "$tool" "$@"
fi
exec docker run --rm -i --network host -v "$PWD:$PWD" -w "$PWD" "${PG_DOCKER_IMAGE:-postgres:16}" "$tool" "$@"
