#!/usr/bin/env bash
# Server-side operations for the CRM, run as the "deploy" user in /opt/crm (copied there by the
# workflows). Every command prints only non-secret information.
#
#   remote.sh deploy <image>    pre-deploy backup, pull, start, health check, auto-rollback on failure
#   remote.sh rollback          switch back to the previously deployed image
#   remote.sh restart           restart the app container
#   remote.sh status            containers, versions, health, disk, memory, backups, certificate
#   remote.sh logs [since]      app and proxy logs (default: last 1h)
#   remote.sh backup            database dump to /var/backups/crm (keeps 14 days); prints the path
set -euo pipefail

APP_DIR=${CRM_APP_DIR:-/opt/crm}
BACKUP_DIR=${CRM_BACKUP_DIR:-/var/backups/crm}
KEEP_DAYS=14
cd "$APP_DIR"
touch release.env

compose() { docker compose --env-file .env --env-file release.env -f compose.prod.yml "$@"; }
get() { grep -E "^$1=" "$2" 2>/dev/null | tail -1 | cut -d= -f2- || true; }
domain() { get CRM_DOMAIN .env; }

write_release() { # current previous
  printf 'CRM_IMAGE=%s\nPREVIOUS_IMAGE=%s\nDEPLOYED_AT=%s\n' "$1" "$2" "$(date -u +%FT%TZ)" > release.env.tmp
  mv release.env.tmp release.env
}

wait_healthy() {
  local id status
  for _ in $(seq 1 60); do
    id=$(compose ps -q app 2>/dev/null || true)
    if [[ -n "$id" ]]; then
      status=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo unknown)
      [[ "$status" == healthy ]] && return 0
      [[ "$status" == unhealthy ]] && break
      (( $(docker inspect --format '{{.RestartCount}}' "$id" 2>/dev/null || echo 0) >= 3 )) && break
      [[ "$(docker inspect --format '{{.State.Status}}' "$id" 2>/dev/null)" == exited ]] && break
    fi
    sleep 3
  done
  echo "App did not become healthy. Last log lines:" >&2
  compose logs --no-color --tail 40 app >&2 || true
  return 1
}

check_https() {
  local d; d=$(domain)
  if curl -fsS --noproxy "*" --max-time 10 --resolve "$d:443:127.0.0.1" "https://$d/api/health" >/dev/null 2>&1; then
    echo "HTTPS OK: https://$d"
  else
    echo "WARNING: https://$d/api/health is not answering yet. If this is the first deploy, check that the"
    echo "domain's DNS A record points at this server; Caddy retries the certificate automatically."
  fi
}

cmd_backup() {
  mkdir -p "$BACKUP_DIR"
  if [[ -z "$(compose ps -q db 2>/dev/null)" ]]; then echo "Database is not running; no backup taken." >&2; return 0; fi
  local file="$BACKUP_DIR/crm-$(date -u +%Y%m%dT%H%M%SZ).dump"
  # Same format as scripts/backup.sh, so scripts/restore.sh and the restore drill work on it.
  compose exec -T db pg_dump -U crm --format=custom --compress=9 --no-owner --no-privileges crm > "$file.partial"
  mv "$file.partial" "$file"
  (cd "$BACKUP_DIR" && sha256sum "$(basename "$file")" > "$(basename "$file").sha256")
  find "$BACKUP_DIR" -name 'crm-*.dump*' -mtime +"$KEEP_DAYS" -delete
  echo "$file"
}

cmd_deploy() {
  local image="${1:?image required}" current previous older
  current=$(get CRM_IMAGE release.env); older=$(get PREVIOUS_IMAGE release.env)
  echo "Deploying $image (currently: ${current:-nothing})"
  docker pull -q "$image" || docker image inspect "$image" >/dev/null
  if [[ -n "$current" ]]; then
    echo "Pre-deploy backup: $(cmd_backup)"
    previous="$current"
  else
    previous=""
  fi
  [[ "$current" == "$image" ]] && previous="$older"
  write_release "$image" "$previous"
  compose up -d --remove-orphans --quiet-pull
  if wait_healthy; then
    echo "App healthy on $image"
    # The first Admin now exists, so the temporary password is no longer needed at rest.
    if grep -q '^CRM_OWNER_PASSWORD=' .env; then sed -i '/^CRM_OWNER_PASSWORD=/d' .env; echo "Removed the one-time owner password from .env"; fi
    check_https
    docker image prune -f >/dev/null || true
    return 0
  fi
  if [[ -n "$previous" ]]; then
    echo "Rolling back to $previous" >&2
    write_release "$previous" "$older"
    compose up -d --remove-orphans --quiet-pull
    wait_healthy && echo "Rolled back; the app is running $previous" >&2
  fi
  return 1
}

cmd_rollback() {
  local current previous
  current=$(get CRM_IMAGE release.env); previous=$(get PREVIOUS_IMAGE release.env)
  [[ -n "$previous" ]] || { echo "No previous release recorded; nothing to roll back to." >&2; return 1; }
  echo "Rolling back from $current to $previous"
  docker pull -q "$previous" || true
  write_release "$previous" "$current"
  compose up -d --remove-orphans --quiet-pull
  wait_healthy && echo "App healthy on $previous" && check_https
}

cmd_status() {
  echo "Release:"; sed 's/^/  /' release.env
  echo; echo "Containers:"; compose ps --format 'table {{.Service}}\t{{.Status}}\t{{.Image}}'
  echo; check_https
  echo; echo "Disk:"; df -h / | sed 's/^/  /'
  echo; echo "Memory:"; free -h | sed 's/^/  /'
  echo; echo "Uptime:$(uptime)"
  echo; echo "Latest backups:"; ls -1t "$BACKUP_DIR"/crm-*.dump 2>/dev/null | head -5 | while read -r f; do echo "  $(basename "$f")  $(du -h "$f" | cut -f1)"; done
  echo; echo "Certificate:"
  echo | openssl s_client -connect 127.0.0.1:443 -servername "$(domain)" 2>/dev/null | openssl x509 -noout -issuer -enddate 2>/dev/null | sed 's/^/  /' || echo "  none yet"
  if [[ -f /var/run/reboot-required ]]; then echo; echo "Note: a security update needs a reboot (automatic at 03:30 IST)."; fi
}

cmd_logs() { compose logs --no-color --timestamps --since "${1:-1h}" app caddy | tail -n 800; }

case "${1:-}" in
  deploy) shift; cmd_deploy "$@" ;;
  rollback) cmd_rollback ;;
  restart) compose up -d --force-recreate --no-deps app && wait_healthy && echo "App restarted (with current .env) and healthy" ;;
  status) cmd_status ;;
  logs) shift; cmd_logs "$@" ;;
  backup) cmd_backup ;;
  *) sed -n '2,12p' "$0"; exit 2 ;;
esac
