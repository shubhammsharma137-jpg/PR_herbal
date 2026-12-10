#!/usr/bin/env bash
# Run a PostgreSQL 16 client tool (pg_dump, pg_restore, psql). Uses the local binary when its
# major version is 16+, otherwise the official image (set PG_DOCKER_IMAGE to force docker).
set -euo pipefail
tool="$1"; shift
if [[ -z "${PG_DOCKER_IMAGE:-}" ]] && command -v "$tool" >/dev/null && [[ "$("$tool" --version | grep -oE '[0-9]+' | head -1)" -ge 16 ]]; then
  exec "$tool" "$@"
fi
# Mount the working directory plus the directory of every absolute file argument (e.g. a
# mktemp dir under /tmp), and run as the caller so output files are not owned by root.
mounts=(-v "$PWD:$PWD")
for arg in "$@"; do
  path="${arg#--file=}"
  if [[ "$path" == /* && "$path" != //* ]]; then
    dir="$(dirname "$path")"; [[ -d "$dir" ]] && mounts+=(-v "$dir:$dir")
  fi
done
exec docker run --rm -i --network host --user "$(id -u):$(id -g)" "${mounts[@]}" -w "$PWD" \
  "${PG_DOCKER_IMAGE:-postgres:16}" "$tool" "$@"
