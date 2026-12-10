#!/usr/bin/env bash
# One-time (and safe to re-run) preparation of a fresh Ubuntu 24.04 VPS for the CRM.
# Normally run by the "Ops" GitHub workflow (action: bootstrap) over SSH as root, which passes:
#   CRM_DOMAIN          e.g. crm.prherbal.in (DNS A record must point at this server)
#   CRM_OWNER_EMAIL     first Admin's email (also used for Let's Encrypt notices)
#   CRM_OWNER_PASSWORD  first Admin's temporary password, 12+ characters (changed at first sign-in)
#
# What it does:
#   - system updates, automatic security updates, 2 GB swap, UTC clock with NTP
#   - Docker Engine + compose plugin from Docker's official apt repository, with log rotation
#   - firewall (ufw): only SSH, HTTP and HTTPS in
#   - fail2ban for SSH; SSH keys only (password login off) once root has an authorized key
#   - non-root "deploy" user (docker group) that the deploy workflow uses, same SSH key as root
#   - /opt/crm with .env holding generated secrets (database password, session secret)
#   - nightly local database backup timer (01:30 IST), kept 14 days in /var/backups/crm
# Secrets are never printed.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

log() { printf '\n==> %s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "run as root"
. /etc/os-release
[[ "${ID:-}" == ubuntu ]] || die "expected Ubuntu, found ${ID:-unknown}"
[[ "${VERSION_ID:-}" == 24.04 ]] || echo "WARNING: tested on Ubuntu 24.04, this is ${VERSION_ID:-unknown}"

: "${CRM_DOMAIN:?CRM_DOMAIN is required}"
: "${CRM_OWNER_EMAIL:?CRM_OWNER_EMAIL is required}"
[[ "$CRM_DOMAIN" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || die "CRM_DOMAIN must be a bare host name like crm.example.com (no https://, no path)"
[[ "$CRM_OWNER_EMAIL" == *@*.* ]] || die "CRM_OWNER_EMAIL does not look like an email address"
if [[ -n "${CRM_OWNER_PASSWORD:-}" ]] && (( ${#CRM_OWNER_PASSWORD} < 12 )); then
  die "CRM_OWNER_PASSWORD must be at least 12 characters"
fi

DEPLOY_USER=deploy
APP_DIR=/opt/crm
BACKUP_DIR=/var/backups/crm

log "System updates"
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold upgrade
apt-get -y -q install ca-certificates curl gnupg ufw fail2ban unattended-upgrades openssl
timedatectl set-timezone UTC || true
timedatectl set-ntp true || true

log "Automatic security updates"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
# Reboot for kernel updates at 03:30 IST (22:00 UTC) only when one is pending.
cat > /etc/apt/apt.conf.d/51crm-unattended <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "22:00";
EOF
systemctl enable --now unattended-upgrades

log "Swap"
if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness=10' > /etc/sysctl.d/90-crm-swap.conf && sysctl -q -p /etc/sysctl.d/90-crm-swap.conf
fi

log "Docker Engine"
if ! command -v docker >/dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get -y -q install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
mkdir -p /etc/docker
if [[ ! -f /etc/docker/daemon.json ]]; then
  cat > /etc/docker/daemon.json <<'EOF'
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" }, "live-restore": true }
EOF
  systemctl restart docker
fi
systemctl enable --now docker

log "Deploy user"
id -u "$DEPLOY_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$DEPLOY_USER"
usermod -aG docker "$DEPLOY_USER"
passwd -l "$DEPLOY_USER" >/dev/null
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
if [[ -s /root/.ssh/authorized_keys ]]; then
  # Same keys as root, minus the temporary ones Hostinger's browser console adds.
  grep -v 'hostinger-managed-key' /root/.ssh/authorized_keys > "/home/$DEPLOY_USER/.ssh/authorized_keys" || true
  chown "$DEPLOY_USER:$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh/authorized_keys"
  chmod 600 "/home/$DEPLOY_USER/.ssh/authorized_keys"
fi

log "SSH hardening"
# Key-only login. Hostinger's browser terminal (Web Console) adds its own temporary key, so it keeps working.
if [[ -s /root/.ssh/authorized_keys ]]; then
  cat > /etc/ssh/sshd_config.d/10-crm.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
MaxAuthTries 4
X11Forwarding no
EOF
  sshd -t && systemctl reload ssh
else
  echo "Root has no authorized SSH key; leaving password login on."
fi
cat > /etc/fail2ban/jail.d/crm.local <<'EOF'
[sshd]
enabled = true
maxretry = 5
findtime = 10m
bantime = 1h
EOF
systemctl enable --now fail2ban
systemctl restart fail2ban

log "Firewall"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null
ufw --force enable >/dev/null
ufw status verbose | sed -n '1,20p'

log "App directory and secrets"
install -d -m 750 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$APP_DIR"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "$BACKUP_DIR"
env_file="$APP_DIR/.env"
touch "$env_file"
chown "$DEPLOY_USER:$DEPLOY_USER" "$env_file"; chmod 600 "$env_file"
# set_env KEY VALUE [keep]: "keep" leaves an existing value alone (generated secrets).
set_env() {
  local key="$1" value="$2" mode="${3:-}"
  if grep -q "^${key}=" "$env_file"; then
    [[ "$mode" == keep ]] && return 0
    local tmp; tmp=$(mktemp); grep -v "^${key}=" "$env_file" > "$tmp" || true; cat "$tmp" > "$env_file"; rm -f "$tmp"
  fi
  printf '%s=%s\n' "$key" "$value" >> "$env_file"
}
set_env POSTGRES_PASSWORD "$(openssl rand -hex 24)" keep
set_env SESSION_SECRET "$(openssl rand -hex 32)" keep
set_env CRM_DOMAIN "$CRM_DOMAIN"
set_env ACME_EMAIL "$CRM_OWNER_EMAIL"
set_env CRM_OWNER_EMAIL "$CRM_OWNER_EMAIL"
[[ -n "${CRM_OWNER_PASSWORD:-}" ]] && set_env CRM_OWNER_PASSWORD "$CRM_OWNER_PASSWORD"
grep -o '^[A-Z_]*=' "$env_file" | tr -d = | sed 's/^/  set: /'

log "Nightly local backup timer (01:30 IST)"
cat > /etc/systemd/system/crm-backup.service <<EOF
[Unit]
Description=CRM database backup
After=docker.service
[Service]
Type=oneshot
User=$DEPLOY_USER
ExecStart=/bin/bash $APP_DIR/remote.sh backup
EOF
cat > /etc/systemd/system/crm-backup.timer <<'EOF'
[Unit]
Description=Nightly CRM database backup
[Timer]
OnCalendar=*-*-* 20:00:00 UTC
Persistent=true
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now crm-backup.timer

log "Server host key (add as the VPS_KNOWN_HOSTS secret if you have not yet)"
for f in /etc/ssh/ssh_host_ed25519_key.pub; do ssh-keygen -lf "$f"; done

log "Bootstrap complete. Next: run the Deploy workflow."
