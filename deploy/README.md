# API deployment runbook

This directory contains the host-level files for the Wordkeep API. The API runs
as the dedicated `wordkeep` user on `127.0.0.1:3100`; Caddy terminates HTTPS on
ports 80 and 443.

## Host layout

| Path | Purpose |
|---|---|
| `/opt/wordkeep` | Git checkout, tracking `origin/main` |
| `/etc/wordkeep/api.env` | Production environment (`root:wordkeep`, `640`) |
| `/opt/wordkeep/.env` | Symlink to `/etc/wordkeep/api.env` |
| `/etc/systemd/system/wordkeep-api.service` | systemd unit |
| `/etc/sudoers.d/wordkeep-api` | Allows the deploy user to restart only the API |
| `/etc/caddy/Caddyfile` | Active Caddy configuration |
| `/etc/caddy/Caddyfile.proxied` | Cloudflare-proxied variant |
| `/var/log/wordkeep/` | API and media-cleanup logs |

Install Bun 1.4.3 at `/usr/local/bin/bun`. Do not point systemd at a Bun binary
inside `/home`, because the unit uses `ProtectHome=true`.

Install the OCR engine used by the manual subtitle reader. The English model is
required; install the Indonesian model too if Indonesian subtitles are used:

```sh
sudo apt-get update
sudo apt-get install -y tesseract-ocr tesseract-ocr-eng tesseract-ocr-ind
tesseract --version
```

The API runs OCR only on demand, with at most one process and a 15-second
deadline, so it needs no extra worker service.

## DNS and TLS modes

### Mode A: direct origin (default)

- DNS: `api.wordkeep.my.id` is an **A record** for the VPS public IP with
  **Proxy status: DNS only**.
- Remove any AAAA record for the API hostname unless the VPS has public IPv6.
- Caddy uses the active `Caddyfile` and obtains a Let's Encrypt certificate
  automatically.
- The direct-mode Caddyfile removes any client-supplied `CF-Connecting-IP`
  header, so login rate limiting cannot be bypassed by spoofing it.
- Port 80 must stay open for ACME HTTP validation and HTTP-to-HTTPS redirects.

### Mode B: Cloudflare proxy

Use this when the API should sit behind Cloudflare again without Cloudflare
Tunnel.

1. Create a Cloudflare Origin Certificate for `api.wordkeep.my.id`.
2. Store the certificate and key as
   `/etc/caddy/certs/api.wordkeep.my.id.pem` and
   `/etc/caddy/certs/api.wordkeep.my.id.key` (`root:caddy`, `640`).
3. Copy `deploy/caddy/Caddyfile.proxied` to `/etc/caddy/Caddyfile`.
4. Run `sudo caddy validate --config /etc/caddy/Caddyfile` and
   `sudo systemctl reload caddy`.
5. Enable the Cloudflare proxy for the A record and set **SSL/TLS → Overview**
   to **Full (strict)**.
6. Keep ports 80 and 443 open. Port 80 remains useful for redirects and for a
   temporary return to Mode A.

A public Let's Encrypt certificate can also work with Cloudflare Full (strict),
but an Origin Certificate avoids ACME renewal complications while the proxy is
enabled.

## Install host files

```sh
sudo install -o root -g root -m 644 deploy/systemd/wordkeep-api.service /etc/systemd/system/
sudo install -o root -g root -m 440 deploy/sudoers/wordkeep-api /etc/sudoers.d/wordkeep-api
sudo install -o root -g root -m 644 deploy/logrotate/wordkeep /etc/logrotate.d/wordkeep
sudo install -o root -g root -m 644 deploy/cron/wordkeep-media-cleanup /etc/cron.d/wordkeep-media-cleanup
sudo install -o root -g root -m 644 deploy/caddy/Caddyfile /etc/caddy/Caddyfile
sudo install -o root -g root -m 644 deploy/caddy/Caddyfile.proxied /etc/caddy/Caddyfile.proxied
sudo systemctl daemon-reload
```

## Database

Create the application role and database with the same locale as the original
production database. The original uses `C.UTF-8`; using the cluster default
`en_US.UTF-8` can change text ordering and pagination.

```sh
sudo -u postgres createdb -O vocabulary_app -T template0 -E UTF8 \
  --locale=C.utf8 vocabulary_memory
```

Restore a dated custom-format dump as the application user so object ownership
stays with `vocabulary_app`:

```sh
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges \
  --dbname="$DATABASE_URL" /path/to/vocabulary_memory.dump
```

## Firewall

Allow only SSH and HTTP(S):

```sh
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80,443/tcp
sudo ufw enable
```

PostgreSQL listens on `127.0.0.1:5432`; do not expose ports 5432 or 3100.

## CI/CD

GitHub Actions deploys with an SSH key added to
`/home/wordkeep/.ssh/authorized_keys`. The workflow updates the checkout,
installs dependencies, runs migrations, restarts the API, and checks
`http://127.0.0.1:3100/health/ready`.

Repository secrets:

- `DEPLOY_HOST`
- `DEPLOY_PORT`
- `DEPLOY_USER`
- `DEPLOY_SSH_KEY`
- `DEPLOY_KNOWN_HOSTS`

The deploy user needs only the sudoers rule in this directory. Database, R2, and
proxy secrets stay in `/etc/wordkeep/api.env` and must never be committed.

## Cutover and rollback

1. Stop the old API and take a final dump.
2. Recreate the new database and restore the final dump.
3. Start the new API and verify local readiness.
4. Switch DNS to the new host.
5. Start Caddy and verify `https://api.wordkeep.my.id/health/ready`.
6. Keep the old host, database, and Cloudflare tunnel intact until the new host
   has been stable for the rollback window.

To roll back, point DNS at the old tunnel or host, stop the new API, and start
the old one. If new data was written on the new host, take a reverse dump before
driving traffic back.
