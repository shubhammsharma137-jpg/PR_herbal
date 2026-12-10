# Production deployment on a Hostinger VPS

The CRM runs on one VPS as three containers: PostgreSQL 16, the app, and Caddy (automatic HTTPS
from Let's Encrypt). Everything after the one-time setup below is driven from GitHub Actions:

| Workflow | When it runs | What it does |
|---|---|---|
| **Deploy** | Automatically after CI passes on `main`, or by hand | Builds the image, pushes it to GitHub Container Registry, takes a pre-deploy backup, starts the new version, waits for the health check, and **rolls back automatically** if it fails. |
| **Ops** › `status` | By hand | Containers, version, HTTPS and certificate, disk, memory, latest backups. |
| **Ops** › `backup` | Nightly at 02:30 IST, or by hand | Fresh database dump, encrypted (AES-256), kept 30 days as a run artifact, off the server. |
| **Ops** › `rollback` | By hand | Switches back to the previously deployed version. |
| **Ops** › `restart` | By hand | Restarts the app container. |
| **Ops** › `logs` | By hand, private repository only | App and proxy logs for the last hour (or `since`). |
| **Ops** › `bootstrap` | Once, by hand | Prepares a fresh server (see step 4). Safe to re-run. |

The server also takes its own nightly backup at 01:30 IST into `/var/backups/crm` (kept 14 days).

Nothing deploys until the `VPS_HOST` and `VPS_SSH_KEY` secrets exist, so merging before the
server is ready is harmless.

---

## One-time setup (about 30 minutes)

### 1. Buy the VPS

1. On hostinger.com choose **VPS Hosting › KVM 2** (2 vCPU, 8 GB RAM is plenty).
2. Server location: **India** (lowest latency for your team).
3. Operating system: **Plain OS › Ubuntu 24.04**. Do not pick a panel or an app template.
4. Set a strong root password when asked and save it in your password manager.
5. Leave the SSH key step for now if it is offered (we add it in step 2), or do step 2 first and paste the key there.

### 2. Make a deploy key and add it to the VPS

On your own computer:

- **Windows:** open **PowerShell** and run
  `ssh-keygen -t ed25519 -C crm-deploy -f "$HOME\.ssh\crm_deploy"`
- **Mac:** open **Terminal** and run
  `ssh-keygen -t ed25519 -C crm-deploy -f ~/.ssh/crm_deploy`

Press **Enter** twice when it asks for a passphrase (GitHub cannot type one). This creates two files:
`crm_deploy` (private, never share it except as a GitHub secret) and `crm_deploy.pub` (public).

Add the public key to the VPS:

1. Open `crm_deploy.pub` in Notepad / TextEdit and copy the single line (starts with `ssh-ed25519`).
2. hPanel › **VPS** › your server › **Manage** › **Settings** › **SSH keys** › **Add SSH key**.
3. Paste it, name it `crm-deploy`, save.
4. On the VPS **Overview** page, note the server's **IP address**.

### 3. Point your domain at the VPS

Pick the address users will open, for example `crm.prherbal.in`. At whoever manages the domain's
DNS (hPanel › **Domains** › your domain › **DNS / Nameservers** if it is with Hostinger):

1. Add an **A** record. Name: `crm` (the part before your domain). Points to: the VPS IP. TTL: default.
2. If the VPS also shows an IPv6 address, add an **AAAA** record the same way (optional).

DNS can take a few minutes to an hour. HTTPS starts working on its own once it resolves.

### 4. Add the GitHub secrets

GitHub › the `PR_herbal` repository › **Settings** › **Secrets and variables** › **Actions** ›
**New repository secret**. Add each of these:

| Name | Value |
|---|---|
| `VPS_HOST` | The VPS IP address from step 2 |
| `VPS_SSH_KEY` | The whole content of the **private** file `crm_deploy` (open it in Notepad / TextEdit, copy everything including the `-----BEGIN` and `-----END` lines) |
| `CRM_DOMAIN` | The domain only, e.g. `crm.prherbal.in` (no `https://`) |
| `CRM_OWNER_EMAIL` | Your email. It becomes the first Admin and gets certificate expiry notices. |
| `CRM_OWNER_PASSWORD` | A temporary password, 12+ characters. You must change it at first sign-in. It is deleted from the server after the first successful deploy. |
| `BACKUP_PASSPHRASE` | A long random passphrase (20+ characters). **Store it in your password manager too: without it the off-server backups cannot be opened.** |

Optional later: `VPS_KNOWN_HOSTS` (see "Pin the server identity" below).

### 5. Prepare the server and deploy

1. GitHub › **Actions** › **Ops** › **Run workflow** › action `bootstrap` › **Run workflow**.
   It takes about 5 minutes. It installs Docker from Docker's official repository, turns on the
   firewall (SSH, HTTP, HTTPS only), fail2ban, automatic security updates, a swap file, a
   non-root `deploy` user, and switches SSH to key-only login. Hostinger's browser terminal keeps working.
2. GitHub › **Actions** › **Deploy** › **Run workflow** (ref `main`) › **Run workflow**.
3. When it is green, open `https://<your domain>` and sign in with `CRM_OWNER_EMAIL` and the temporary password.
4. Optional extra safety: hPanel › VPS › **Backups** (weekly snapshots of the whole server).

From now on every merge to `main` that passes CI deploys itself.

### Pin the server identity (recommended)

The first run trusts the server's SSH identity automatically and prints a line under a yellow
warning in the run log (it starts with your IP and `ssh-ed25519`). Copy that line into a new
secret `VPS_KNOWN_HOSTS`. After that, a run refuses to talk to anything pretending to be your server.

### Make the repository private (recommended)

This repository is currently public, so anyone can read Actions run logs. The workflows never
print secrets, but the `logs` action is refused while the repo is public because app logs can
contain customer names. GitHub › repository **Settings** › **General** › **Danger Zone** ›
**Change visibility** › **Make private**. Private repositories get 2,000 free Actions minutes a month,
which is enough for this project.

---

## Restoring from an off-server backup

1. GitHub › **Actions** › **Ops** › pick a `backup` run › **Artifacts** › download the zip, unzip it.
2. Decrypt (Mac/Linux, or Windows with Git Bash / WSL):
   `gpg --decrypt --output crm-XXXX.dump crm-XXXX.dump.gpg` and enter `BACKUP_PASSPHRASE`.
3. Follow `docs/RUNBOOK.md` › "Restore after an incident" (restore into an empty database, never over the live one).

## How a deploy rolls back

- Before starting a new version the server dumps the database (`/var/backups/crm`).
- If the new app is not healthy within about 3 minutes, the previous version is started again
  and the workflow fails with the last log lines.
- Database migrations only add to the schema, so the previous version normally runs on the newer
  schema. If a release ever needs a destructive migration, its PR must say so and include a restore plan.

## Files

- `deploy/bootstrap.sh`: server preparation (run by Ops › bootstrap)
- `deploy/compose.prod.yml`, `deploy/Caddyfile`: production stack, copied to `/opt/crm` on every deploy
- `deploy/remote.sh`: deploy, rollback, status, logs and backup on the server
- `.github/workflows/deploy.yml`, `.github/workflows/ops.yml`, `.github/actions/ssh-setup`
- On the server: `/opt/crm/.env` (generated secrets, never in git), `/opt/crm/release.env` (current and previous image)

## Changing a setting on the server

Optional settings such as `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`,
`INDIAMART_WEBHOOK_TOKEN` or `LOG_LEVEL` live in `/opt/crm/.env`. Open the Hostinger browser
terminal, run `sudo -u deploy nano /opt/crm/.env`, add the line, save, then run Ops › `restart`.
(A Claude session can also walk you through it.)

Note: GitHub pauses scheduled workflows in a repository with no activity for 60 days. The server's
own nightly backup keeps running regardless; re-enable the Ops workflow from the Actions tab if that happens.
