# API deployment runbook

This directory contains the host-level files for the Wordkeep API. The API runs
as the dedicated `wordkeep` user on `127.0.0.1:3100`; Caddy terminates HTTPS on
ports 80 and 443.

## Host layout

| Path | Purpose |
|---|---|
| `/opt/wordkeep` | Git checkout, tracking `origin/main` |
| `/etc/wordkeep/api.env` | Production environment (`root:wordkeep`, `640`) |
| `/etc/wordkeep/api.env.r2` | Failover environment pointing at R2 (`root:wordkeep`, `640`) |
| `/etc/wordkeep/rustfs-app.env` | Scoped RustFS S3 credentials (`root:root`, `600`) |
| `/etc/default/rustfs` | RustFS root credentials and listeners (`root:root`, `600`) |
| `/data/rustfs` | RustFS object data |
| `/opt/wordkeep/.env` | Symlink to `/etc/wordkeep/api.env` |
| `/etc/systemd/system/wordkeep-api.service` | systemd unit |
| `/etc/sudoers.d/wordkeep-api` | Allows the deploy user to restart only the API |
| `/etc/caddy/Caddyfile` | Active Caddy configuration |
| `/etc/caddy/Caddyfile.proxied` | Cloudflare-proxied variant |
| `/var/log/wordkeep/` | API, OCR backfill, subtitle import, video import, media-cleanup, r2-sync, and db-backup logs |
| `/var/lib/wordkeep/video-inbox` | Drop folder for films waiting for a video frame worker |
| `/opt/wordkeep/static/ffmpeg` | Pinned ffmpeg.wasm core served to the browser importer |
| `/var/lib/wordkeep/youtube-downloads` | Temporary YouTube downloads owned by the video worker |
| `/var/lib/wordkeep/youtube-downloads/cookies.txt` | Master Netscape cookie jar uploaded from Settings (`wordkeep:wordkeep`, `600`) |
| `/var/lib/wordkeep/deno-cache` | Persistent Deno cache used by yt-dlp challenges |
| `/var/lib/wordkeep/yt-dlp-cache` | Persistent yt-dlp cache for player metadata |

Install Bun 1.5.0 at `/usr/local/bin/bun`. Do not point systemd at a Bun binary
inside `/home`, because the unit uses `ProtectHome=true`.

To upgrade Bun on an existing host, install the target release outside `/home`,
replace the binary, and restart the API so the running process uses it:

```sh
curl -fsSL https://bun.sh/install | bash -s "bun-v1.5.0"
sudo install -o root -g root -m 755 "$HOME/.bun/bin/bun" /usr/local/bin/bun
sudo ln -sfn /usr/local/bin/bun /usr/local/bin/bunx
rm -rf "$HOME/.bun"
/usr/local/bin/bun --version
sudo systemctl restart wordkeep-api.service
curl --fail http://127.0.0.1:3100/health/ready
```

The service unit and cron jobs call `/usr/local/bin/bun` directly, so updating
that binary covers the API and all background workers; the short-lived cron
jobs pick up the new release on their next run.

Install the OCR engine used by the manual subtitle reader and the scheduled
Context backfill. The engine and the packaged language data are required for
Indonesian; English reads run on the
best-quality LSTM data already vendored in the repo
(`apps/api/assets/tessdata/eng.traineddata`), so the distro English model only
serves as the fallback when the vendored directory is missing:

```sh
sudo apt-get update
sudo apt-get install -y tesseract-ocr tesseract-ocr-eng tesseract-ocr-ind
tesseract --version
```

The vendored English data is preferred automatically: English OCR runs set
`TESSDATA_PREFIX` to the vendored directory. Keep the vendored files on the
host when deploying (the repository must not be sparse-checked-out without
`apps/api/assets`), because without them English OCR falls back to the distro
fast model that misreads real subtitle frames. The best model also costs about
1.5x the runtime of the fast one; the OCR request budget sheds its
optional follow-up passes before it fails an English read. Provenance and the
update procedure for the vendored data live in
`apps/api/assets/tessdata/README.md`.

The API serves the manual OCR endpoint on demand. A separate scheduled batch,
described below, fills empty Context from the display image. Both paths share
the same 15-second per-read deadline and single OCR slot per process, so neither
needs a worker service or a second OCR concurrency budget.

Video frame imports use FFmpeg to probe the film, read its text subtitle track,
and extract one still per cue. Install it before enabling the video worker:

```sh
sudo apt-get update
sudo apt-get install -y ffmpeg
ffmpeg -version
```

The subtitle overlay uses the bundled Roboto variable font in
`apps/api/assets/fonts/`, so no system font package is required. The worker's
cron `PATH` must include `/usr/bin` for FFmpeg.

### ffmpeg.wasm core for the phone importer

The browser/PWA importer reads embedded subtitle tracks on the phone, and its
ffmpeg.wasm core is about 30.7 MiB. That is above Cloudflare Pages' 25 MiB
per-file limit, so the files are served by Caddy from the API origin rather
than deployed with the frontend. Install the pinned version on the API host:

```sh
cd /opt/wordkeep
sudo deploy/scripts/install-ffmpeg-core.sh
```

The script downloads the ESM `ffmpeg-core.js` and `ffmpeg-core.wasm` for the
pinned `0.12.10` core, verifies both SHA-256 hashes, and installs them under
`/opt/wordkeep/static/ffmpeg/0.12.10/esm/` as `root:root` mode `644`. The
checked-in Caddyfiles expose that directory at `/static/ffmpeg/*` with CORS and
a one-year immutable cache. The ESM build is required because
`@ffmpeg/ffmpeg` loads its worker as a module worker, which cannot use the UMD
core. Verify the route after reloading Caddy:

```sh
curl -fsSI https://api.wordkeep.my.id/static/ffmpeg/0.12.10/esm/ffmpeg-core.wasm
```

Production and preview builds read `apps/web/.env.production`, which sets
`VITE_FFMPEG_CORE_URL=https://api.wordkeep.my.id/static/ffmpeg/0.12.10/esm`. Keep
that file as the source of truth: Cloudflare reconciles production plaintext
variables from `wrangler.toml` on deploy, so a dashboard-only override is not
durable. If you bump the core version, update `@ffmpeg/ffmpeg`, the checksum
map in `deploy/scripts/install-ffmpeg-core.sh`, and
`apps/web/.env.production` together.

YouTube imports additionally need `yt-dlp` and Deno. yt-dlp uses Deno to run
YouTube's JavaScript player challenges; without it, format discovery and
caption downloads can fail with an unavailable-format or sign-in error. Install
both as root-owned binaries outside `/home` because the API unit uses
`ProtectHome=true`:

```sh
# Deno
curl -fsSL https://deno.land/install.sh | sh
sudo install -m 755 "$HOME/.deno/bin/deno" /usr/local/bin/deno
rm -rf "$HOME/.deno"
deno --version

# yt-dlp standalone release, so YouTube changes are picked up without pip
sudo curl -fsSL -o /usr/local/bin/yt-dlp \
  https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp
sudo chmod 755 /usr/local/bin/yt-dlp
yt-dlp --version
```

Keep yt-dlp current. YouTube changes its player frequently; a stale binary can
fail to solve the player's JavaScript challenge and make every stream look
unavailable. Install the weekly updater below. It keeps the previous three
releases under `/root` for rollback, and the API and cron workers pick up the
new binary on their next yt-dlp invocation, so no service restart is needed.

```sh
sudo install -o root -g root -m 755 \
  deploy/scripts/update-ytdlp.sh /usr/local/sbin/wordkeep-update-ytdlp
sudo install -o root -g root -m 644 \
  deploy/cron/wordkeep-ytdlp-update /etc/cron.d/wordkeep-ytdlp-update
sudo /usr/local/sbin/wordkeep-update-ytdlp
sudo tail /var/log/wordkeep/ytdlp-update.log
```

The manual run is safe: it reports "already current" when the installed version
matches the latest release.

Create the download and cache directories. The cookie jar is created by the
application when the owner uploads it; do not copy it onto the host by hand:

```sh
sudo install -d -o wordkeep -g wordkeep -m 750 /var/lib/wordkeep/youtube-downloads
sudo install -d -o wordkeep -g wordkeep -m 750 /var/lib/wordkeep/deno-cache
sudo install -d -o wordkeep -g wordkeep -m 750 /var/lib/wordkeep/yt-dlp-cache
```

Sign in to youtube.com in a dedicated browser profile, export the cookies in
Netscape format (for example with the **Get cookies.txt LOCALLY** extension),
then open **Settings -> General -> YouTube cookies** in Wordkeep and upload the
file. The API replaces the app-managed jar atomically at mode `600` and shows
only its timestamp and size. Cookie values are never returned by the status API
or written to logs. Upload and removal require the normal browser session; they
are not available to `video_import` API keys.

The API and worker never hand the master cookie file to yt-dlp directly; each
run copies it into a private working directory with mode `600`, because yt-dlp
may rewrite the jar. Upload a fresh export when YouTube starts asking the server
to confirm it is not a bot. A missing or expired jar surfaces as
`YOUTUBE_AUTH_REQUIRED` in the import dialog with a link back to the settings
card.

Set the YouTube values in `/etc/wordkeep/api.env` (the values below match the
shipped defaults):

```sh
YTDLP_PATH=/usr/local/bin/yt-dlp
YOUTUBE_WORK_DIR=/var/lib/wordkeep/youtube-downloads
YOUTUBE_TEMP_DIR=/tmp/wordkeep-youtube
YOUTUBE_COOKIES_PATH=/var/lib/wordkeep/youtube-downloads/cookies.txt
YOUTUBE_DENO_DIR=/var/lib/wordkeep/deno-cache
YOUTUBE_CACHE_DIR=/var/lib/wordkeep/yt-dlp-cache
YOUTUBE_MAX_DURATION_MINUTES=360
YOUTUBE_MAX_BYTES=8589934592
YOUTUBE_MAX_HEIGHT=720
YOUTUBE_JS_RUNTIME=deno
```

`YOUTUBE_COOKIES_PATH` is the one master jar the API replaces and the worker
reads. Keep it inside a directory writable by `wordkeep`. If you override it
(some hosts prefer `/etc/wordkeep/youtube-cookies.txt`), make that directory
writable by the service user as well; otherwise uploads return
`YOUTUBE_COOKIES_READ_ONLY` and the jar has to be refreshed manually. The
shipped unit already grants write access to
`/var/lib/wordkeep/youtube-downloads`.

The API unit keeps `PrivateTmp=true` and `ProtectSystem=strict`, so API
inspections use their own `/tmp/wordkeep-youtube` and a temporary Deno/cache
directory. The host directories above are for the cron worker, which runs
without the systemd sandbox. `YOUTUBE_WORK_DIR` must be writable by `wordkeep`
and is also mounted writable into the API unit so canceling an import can
remove an old work folder. Restart the API after changing this unit or the
environment, then reload the cron entries if you changed their schedule.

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

## Object storage (RustFS)

The API uses generic S3 settings, so production can use RustFS and fail over to
Cloudflare R2 without a code change. Production currently runs RustFS 1.0.6 on
this host. R2 is kept as a live sync replica for failover; it is not a separate
backup.

Install the x86_64 Debian package from the RustFS GitHub release and verify its
published SHA-256. `--force-confold` keeps the existing `/etc/default/rustfs`
credentials, which dpkg would otherwise prompt to replace:

```sh
curl -fsSLO https://github.com/rustfs/rustfs/releases/download/1.0.6/rustfs-linux-x86_64-gnu-v1.0.6.deb
# SHA-256: 6082672973699ddd6fdd01485a6d8e0db678e28b3ab305259a9dac4385049eb4
sudo dpkg --force-confold -i rustfs-linux-x86_64-gnu-v1.0.6.deb
```

The package is not held. There is no RustFS apt repository on the host, so
`apt upgrade` will not move it; upgrade by installing the next `.deb`.

Configure `/etc/default/rustfs` (`root:root`, `600`) with generated credentials
and loopback-only listeners:

```sh
RUSTFS_ACCESS_KEY=replace-with-a-generated-root-access-key
RUSTFS_SECRET_KEY=replace-with-a-generated-root-secret
RUSTFS_VOLUMES=/data/rustfs
RUSTFS_ADDRESS=127.0.0.1:9000
RUSTFS_CONSOLE_ADDRESS=127.0.0.1:9001
RUSTFS_CONSOLE_ENABLE=true
RUSTFS_OBS_LOGGER_LEVEL=warn
RUSTFS_OBS_LOG_DIRECTORY=/var/log/rustfs/
```

The package creates the `rustfs` service user and owns `/data/rustfs` and
`/var/log/rustfs`. Do not expose ports 9000 or 9001 publicly; use an SSH tunnel
for the console. Start and check the service:

```sh
sudo systemctl enable --now rustfs
curl -fsS http://127.0.0.1:9000/health/ready
```

### Bucket and scoped credentials

Create the bucket and a bucket-scoped application user with `mc`. Keep the root
credentials only in `/etc/default/rustfs`; the API must use the scoped user.
Store the application credentials in `/etc/wordkeep/rustfs-app.env` (`600`).

```sh
mc alias set rustfs-local http://127.0.0.1:9000 "$RUSTFS_ACCESS_KEY" "$RUSTFS_SECRET_KEY"
mc mb --ignore-existing rustfs-local/vocabulary-memory
mc admin user add rustfs-local "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY"
mc admin policy create rustfs-local wordkeep-rw deploy/rustfs/wordkeep-rw.json
mc admin policy attach rustfs-local wordkeep-rw --user "$S3_ACCESS_KEY_ID"
```

Set these values in `/etc/wordkeep/api.env`. The internal endpoint is used for
server-side reads and writes; the public endpoint is used only to sign browser
URLs. The bucket stays private.

```sh
S3_ENDPOINT=http://127.0.0.1:9000
S3_PUBLIC_ENDPOINT=https://s3.wordkeep.my.id
S3_REGION=us-east-1
S3_FORCE_PATH_STYLE=true
S3_ACCESS_KEY_ID=replace-with-scoped-access-key
S3_SECRET_ACCESS_KEY=replace-with-scoped-secret
S3_BUCKET_NAME=vocabulary-memory
S3_PRESIGNED_URL_TTL_SECONDS=900
VAPID_PUBLIC_KEY=replace-with-public-key
VAPID_PRIVATE_KEY=replace-with-private-key
VAPID_SUBJECT=mailto:owner@example.com
```

### Web Push review cards

Review cards are optional. Generate a VAPID key pair once and keep both keys in
`/etc/wordkeep/api.env`; the API exposes only the public key to the browser.

```sh
bunx web-push generate-vapid-keys
```

Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and a contact `VAPID_SUBJECT`
(`mailto:` or `https://`). Restart `wordkeep-api.service` after changing them.
Leave both keys unset to run without review cards. The scheduler runs inside the
API process and checks once a minute; each owner opts in from **Review → Review
cards** on the device that should receive them. Changing the key pair
invalidates existing subscriptions, so every device must opt in again.

### Public S3 hostname

Create a DNS-only (grey-cloud) A record for `s3.wordkeep.my.id` pointing at the
VPS public IP. Caddy passes the signed `Host` header through unchanged; do not
add a `header_up Host` override because it can drop a non-default port. After
DNS and the A record are correct:

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
curl -fsS https://s3.wordkeep.my.id/health/ready
```

Do not proxy this hostname through Cloudflare. ACME HTTP validation fails when
the record is proxied without an Origin Certificate, and presigned uploads are
better kept outside Cloudflare's request limits.

### Migration and rollback

Use `mc` for R2 <-> RustFS copies. Always use `ALIAS/BUCKET` paths, not
`ALIAS:BUCKET`: the colon form is treated as a local filesystem path and can
silently create a local copy instead of touching R2. Do not use
`mc mirror --preserve` against RustFS: it requests metadata during listing and
failed on 1.0.3 with `ListObjectsV2 search parameter metadata not implemented`.
Re-test before relying on it on a newer release. Content types are preserved by
a normal mirror. Verify object counts and sizes after each run.

The initial migration copied R2 into RustFS:

```sh
mc mirror --overwrite r2/vocabulary-memory rustfs-local/vocabulary-memory
mc ls --recursive --json r2/vocabulary-memory | wc -l
mc ls --recursive --json rustfs-local/vocabulary-memory | wc -l
```

During the trial, `wordkeep-r2-sync` mirrors RustFS back to R2 so the R2 bucket
is ready to serve traffic. A failover environment is kept at
`/etc/wordkeep/api.env.r2`; it uses the R2 endpoint, `S3_REGION=auto`,
`S3_FORCE_PATH_STYLE=false`, and the R2 credentials. Derive it from `api.env`
by replacing the `S3_*` storage values and keep it `root:wordkeep`, `640`. To
fail over:

```sh
sudo mv /etc/cron.d/wordkeep-r2-sync /root/wordkeep-r2-sync.cron.disabled
sudo ln -sfn /etc/wordkeep/api.env.r2 /opt/wordkeep/.env
sudo chown -h wordkeep:wordkeep /opt/wordkeep/.env
sudo systemctl restart wordkeep-api
curl -fsS http://127.0.0.1:3100/health/ready
```

Test a presigned read and an upload before relying on the switch. To return to
RustFS, stop the API, mirror R2 back to RustFS once, point `/opt/wordkeep/.env`
at `/etc/wordkeep/api.env`, start the API, and restore the sync cron.

### R2 sync replica

`deploy/sync/wordkeep-r2-sync` keeps the private R2 bucket
`r2-sync/vocabulary-memory` an exact replica of RustFS. It uses
`mc mirror --overwrite --remove`; objects deleted in RustFS are deleted in R2.
This is a failover replica, not a backup or archive. The script refuses to run
when the source is empty or when its object count drops below 50% of the last
successful run, so a broken source cannot wipe R2 by accident.

Create the dedicated alias from the existing R2 credentials:

```sh
set -a; . /etc/wordkeep/api.env; set +a
mc alias set --api S3v4 r2-sync \
  "https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com" \
  "$R2_ACCESS_KEY_ID" "$R2_SECRET_ACCESS_KEY"
```

Install the script and the 5-minute cron entry:

```sh
sudo install -o root -g root -m 755 deploy/sync/wordkeep-r2-sync /usr/local/bin/
sudo install -o root -g root -m 644 deploy/cron/wordkeep-r2-sync /etc/cron.d/
sudo install -d -o root -g root -m 755 /var/lib/wordkeep
sudo install -d -o wordkeep -g wordkeep -m 755 /var/log/wordkeep
sudo touch /var/log/wordkeep/r2-sync.log
sudo chown wordkeep:wordkeep /var/log/wordkeep/r2-sync.log
sudo chmod 640 /var/log/wordkeep/r2-sync.log
```

The script uses root's `mc` aliases `rustfs-app` and `r2-sync`. Check
`/var/log/wordkeep/r2-sync.log` after the first run. The last successful object
count is stored in `/var/lib/wordkeep/r2-sync.count`. For a deliberate bulk
deletion, run the script once with `R2_SYNC_ALLOW_SHRINK=1`.

### Database backup

This VPS is resold infrastructure without provider snapshots. The optional
`deploy/backup/wordkeep-db-backup` job creates a custom-format `pg_dump`,
verifies it with `pg_restore --list`, uploads it to a separate private R2
bucket (`wordkeep-db-backup`) under `postgres/`, and keeps 14 remote copies
plus 2 local copies. The bucket is not created by this runbook. Create it and
grant the R2 token write access before enabling the job. The bucket is private;
Cloudflare encrypts it at rest. Add client-side encryption if the database
contents require protection from the R2 account as well.

The trial deployment has the database backup cron disabled. Local dumps under
`/var/backups/wordkeep` remain. R2 contains only `vocabulary-memory`; the old
`wordkeep-media-backup` bucket does not exist. The old script used the wrong
`r2:` path form, so it wrote local copies instead of uploading to R2; those
copies have been removed. Install the cron file below only after creating the
target bucket.

```sh
sudo install -o root -g root -m 755 deploy/backup/wordkeep-db-backup /usr/local/bin/
sudo install -o root -g root -m 644 deploy/cron/wordkeep-db-backup /etc/cron.d/
sudo touch /var/log/wordkeep/db-backup.log
sudo chown wordkeep:wordkeep /var/log/wordkeep/db-backup.log
sudo chmod 640 /var/log/wordkeep/db-backup.log
```

The cron runs at 03:17 server time (Asia/Jakarta, WIB). Restore a dump into a
separate database first, then verify login and representative records:

```sh
mc cp r2/wordkeep-db-backup/postgres/<dump-file> /tmp/
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges \
  --dbname="$DATABASE_URL" /tmp/<dump-file>
```

If provider snapshots become available, enable them as an additional layer;
they are not a substitute for the R2 replica or the optional database dumps.

### Capacity

The disk is 40 GB. Keep media below roughly 20 GB so PostgreSQL, the OS, and
logs retain headroom. Monitor `/data/rustfs` and `/` regularly:

```sh
df -h /
du -sh /data/rustfs
```

RustFS used about 100 MB of RSS after installation and roughly 370 MB after the
initial 2,060-object migration. Monitor it on the 2 GB host; keep at least
500 MB available memory.

## Background OCR backfill

OCR is local Tesseract on the API host; no screenshot leaves the VPS for OCR.
The manual subtitle reader serves on-demand requests. A separate scheduled batch
fills empty Context on image captures from the stored display image and never
touches text captures or captures that already have Context.

Both paths use the vendored English data and one OCR slot per process. The batch
should run with `VIPS_CONCURRENCY=1`, `nice -n 19`, `flock`, a small `--limit`,
and a `--max-runtime` shorter than the cron interval. The shipped cron runs every
5 minutes as `wordkeep`, processes at most 10 captures, stops starting new work
at 240 seconds, and logs to `/var/log/wordkeep/ocr.log`.

Apply the database migration first, then dry-run a small batch:

```sh
cd /opt/wordkeep
sudo -u wordkeep /usr/local/bin/bun --env-file=.env \
  apps/api/scripts/ocr-backfill.ts --limit 30
```

Inspect the printed text, confidence, and weak-word counts. Apply a small batch
and inspect the capture page suggestions and the `applied` rows:

```sh
sudo -u wordkeep /usr/local/bin/bun --env-file=.env \
  apps/api/scripts/ocr-backfill.ts --apply --limit 30 --max-runtime 240
```

A 1,226-capture archive with 1,126 pending images runs at roughly 120 captures
per hour on this host, so the initial backlog takes about 9–10 hours. The cron
resumes until `pending` reaches zero. `empty` and `failed` rows are not retried
unless `--retry-failed` is passed; `dismissed`, `skipped`, and `applied` rows are
never reprocessed.

Install the cron only after the dry run and small apply are satisfactory:

```sh
sudo install -o root -g root -m 644 deploy/cron/wordkeep-ocr /etc/cron.d/wordkeep-ocr
sudo install -d -o wordkeep -g wordkeep -m 755 /var/log/wordkeep
sudo touch /var/log/wordkeep/ocr.log
sudo chown wordkeep:wordkeep /var/log/wordkeep/ocr.log
sudo chmod 640 /var/log/wordkeep/ocr.log
```

Monitor `pending`/`applied`/`suggested`/`empty`/`failed` counts,
`/var/log/wordkeep/ocr.log`, API latency, and available memory. Pause the job by
moving `/etc/cron.d/wordkeep-ocr` out of `/etc/cron.d` if OCR competes with
curation.

To roll back autofilled Context, clear only rows with `context_source = 'ocr'`;
manual Context is untouched. The exact statement is in the root `README.md`.

## Subtitle import worker

SRT uploads stage their cues in PostgreSQL and return immediately. The
`subtitle:import` worker turns one pending cue into one Inbox Capture every two
seconds, up to 30 cues per run, then exits. The shipped cron runs every minute
with `flock` and `nice`; later imports wait until the earlier import finishes.
This pacing is deliberate: a large subtitle file should arrive as a readable
stream, not as one burst that buries the Inbox.

Run a small batch once before enabling the cron:

```sh
cd /opt/wordkeep
sudo -u wordkeep /usr/local/bin/bun --env-file=.env \
  apps/api/scripts/subtitle-import.ts --limit 5 --pace-ms 2000
```

Check that the cues appear in order and that a multi-line cue keeps its line
breaks. Then install the cron and log file:

```sh
sudo install -o root -g root -m 644 \
  deploy/cron/wordkeep-subtitle-import /etc/cron.d/wordkeep-subtitle-import
sudo install -d -o wordkeep -g wordkeep -m 755 /var/log/wordkeep
sudo touch /var/log/wordkeep/subtitle-import.log
sudo chown wordkeep:wordkeep /var/log/wordkeep/subtitle-import.log
sudo chmod 640 /var/log/wordkeep/subtitle-import.log
```

Monitor the worker and the staged imports:

```sh
sudo tail -f /var/log/wordkeep/subtitle-import.log
psql "$DATABASE_URL" -c \
  "select status, count(*) from subtitle_imports group by status order by status"
```

The worker is idempotent: a cue id is also the id of the Capture it creates, so a
retry after a crash cannot insert the same cue twice. Canceling an import from
the Session or Inbox page stops future cues and leaves the cues already in the
Inbox in place. To pause all imports, move
`/etc/cron.d/wordkeep-subtitle-import` out of `/etc/cron.d`; queued imports stay
queued until it is restored.

## Video frame import worker

The **Import** action's **Server file** source reads a film from
`VIDEO_INBOX_DIR` and turns every English subtitle cue into one image Capture
in the Inbox. It does not upload the
film through the browser: copy the file over SFTP into the drop folder first.
The API only lists and probes files and records a **Run now** request; the
scheduled `video:import` worker writes frames and may delete the source.

Create the drop folder and confirm the owner can read every uploaded file:

```sh
sudo install -d -o wordkeep -g wordkeep -m 750 /var/lib/wordkeep/video-inbox
sudo -u wordkeep ffprobe /var/lib/wordkeep/video-inbox/La.boum.1980.mkv
```

### Upload a film from a phone

The VPS has no FTP daemon. Use SFTP over SSH with the same account and key you
use for `ssh`, upload the film to a temporary directory such as `/tmp`, then
move it into the drop folder with `install`. The drop folder is owned by
`wordkeep` and is read-only to the API, so an upload made directly into it may
be unreadable to the worker.

1. Upload the film over SFTP to `/tmp/`. Any filename works; keep the extension.
2. Open a terminal session on the VPS and move the file into the drop folder:

   ```sh
   sudo install -m 640 -o wordkeep -g wordkeep /tmp/FILM.mkv /var/lib/wordkeep/video-inbox/
   rm /tmp/FILM.mkv
   ```

   Use `install`, not `mv`. `mv` keeps the owner of the uploaded file, and the
   worker runs as `wordkeep`, so it may not be able to read the file.
3. Confirm the worker can read it:

   ```sh
   sudo -u wordkeep ffprobe -v error -show_entries format=duration,size -of default=nw=1 \
     /var/lib/wordkeep/video-inbox/FILM.mkv
   ```
4. Queue the import from the web app. **Import** on a Session page, then
   **Server file**, sends the frames into that Session; on the Inbox page it
   sends them into the Inbox.
   Select **Run now** on the queued import to start it within a minute. Without
   an import row, the worker leaves the file alone; the 01:00 batch only
   processes imports created from the app.

Keep these limits in mind:

- Wait for the SFTP transfer to finish before queueing. A partial file is listed
  but fails probing.
- The worker accepts `.mkv`, `.mp4`, `.m4v`, `.mov`, `.avi`, and `.webm`, up to
  `VIDEO_MAX_BYTES` (8 GB by default). It skips symlinks, dotfiles, and
  non-regular files.
- The import accepts SDR video up to 1080p. HDR and 4K files are rejected.
- English text subtitle tracks such as SubRip, ASS, and WebVTT are burned in.
  Image-based tracks such as PGS need an uploaded SRT instead.
- Only the cron worker writes to or deletes from the drop folder. The API unit
  mounts it read-only.

### Import from YouTube

The same **Import** dialog accepts a YouTube watch URL through **YouTube URL**.
Paste a canonical link and the API asks yt-dlp for the title, channel,
duration, and English caption tracks, writes a small caption preview, and
queues the import. The
worker downloads the selected subtitles first, then a video-only 480p or 720p
stream (480p by default); each cue becomes one image Capture in the Inbox or
the chosen Session. After a
clean run it deletes the downloaded video and its work folder. The source video
is never kept in `VIDEO_INBOX_DIR`, and the browser never uploads it.

The dialog offers these choices:

- **Creator captions** are preferred automatically. They come from the video
  owner and are marked as manual in the import record.
- **Auto-generated captions** are used when a video has no creator track, or
  when you explicitly choose them. They carry an `Auto-generated captions`
  badge in the capture tile and details sheet, and every frame stores
  `context_source = subtitle_auto`. The details link points at the exact
  YouTube timestamp for the cue, so the owner can check the wording against the
  source. Auto captions are cleaned conservatively: sound-only cues are skipped
  and rolling duplicate lines from YouTube's automatic captions are collapsed;
  wording is never rewritten.
- Auto-translated English tracks are not supported in v1. A video whose only
  English option is a translation fails clearly instead of importing machine
  translations. A video with no English captions at all also fails during
  inspection, before the worker downloads the video.

Limits and behavior:

- Only YouTube watch, share, Shorts, live, embed, and `youtu.be` URLs that
  resolve to one 11-character video id are accepted. Playlists, active live
  streams, private, age-restricted, and region-blocked videos are rejected.
  Raw user input is never passed to yt-dlp; the worker only sees the canonical
  `https://www.youtube.com/watch?v=<id>` URL.
- Videos must be SDR and at most `YOUTUBE_MAX_DURATION_MINUTES` (360 by
  default, six hours). The dialog offers 480p (default) and 720p. Downloads use
  the short side of the frame (`res`), so portrait videos are handled correctly.
  Downloads target `YOUTUBE_MAX_HEIGHT` (720p by default) and are rejected above
  `YOUTUBE_MAX_BYTES` (8 GB by default); audio is never downloaded. A six-hour
  720p frame import can download several gigabytes, while a timestamp-only
  import skips the video entirely.
- Only one active import per YouTube video is allowed. Completed imports can be
  repeated later.
- The API inspection runs inside the systemd sandbox and uses
  `YOUTUBE_TEMP_DIR`; it never writes to `YOUTUBE_WORK_DIR`. The worker owns
  long downloads and creates one folder per import under `YOUTUBE_WORK_DIR`.
- A failed cue keeps the downloaded video and work folder for the existing
  48-hour retry window. **Retry failed** reuses the kept download instead of
  downloading it again. If the failure happened before any cue existed, retry
  queues a fresh download. **Cancel** also removes the work folder.
- The 07:00 cleanup pass deletes work folders older than 48 hours. Completed
  imports are deleted immediately after a clean run. The persistent Deno and
  yt-dlp caches are never cleaned by the application, so keep an eye on their
  size if you import many videos.

#### SABR and JavaScript challenge failures

YouTube increasingly serves SABR-only streams to datacenter IPs. yt-dlp has to
solve the player's JavaScript challenge with Deno to get direct stream URLs.
When that fails, the verbose output contains lines such as:

```text
WARNING: ... n challenge solving failed
WARNING: ... Only images are available for download
ERROR: Requested format is not available
```

The API maps that combination to `YOUTUBE_JS_CHALLENGE_FAILED` (HTTP 503) and
logs a `source: yt-dlp` warning with the failing lines. A format selection
failure without those hints is `YOUTUBE_FORMAT_UNAVAILABLE` (HTTP 400). Neither
means the dialog's 480p or 720p choice is unavailable; the height is a sort
preference, not a filter.

Check the host with the same binaries the service uses:

```sh
sudo -u wordkeep /usr/local/bin/yt-dlp --version
sudo -u wordkeep /usr/local/bin/deno --version   # 2.3.0 or newer
sudo -u wordkeep /usr/local/bin/yt-dlp -v \
  --cookies /var/lib/wordkeep/youtube-downloads/cookies.txt \
  -f 'bv*' -S 'res:480,codec:h264' --simulate \
  -O '%(format_id)s %(resolution)s' \
  'https://www.youtube.com/watch?v=<video-id>'
```

Run the last command without `--cookies` too if YouTube keeps asking for a
sign-in check. Fixes, in order: run the weekly yt-dlp updater (the standalone
release bundles the EJS scripts), install Deno 2.3.0 or newer outside `/home`
because the API unit uses `ProtectHome=true`, make `YOUTUBE_DENO_DIR` and
`YOUTUBE_CACHE_DIR` writable by `wordkeep`, and refresh an expired cookie jar.
Distribution packages older than late 2025 do not understand `--js-runtimes`;
use the standalone binary.

#### Timestamp-only imports and on-demand frames

The dialog has a **Capture frames now** checkbox, on by default. Clear it when
you only want the timestamped cues: the import downloads the captions but skips
the video entirely, and each cue becomes a `moment` Capture with its cue text,
subtitle timing, and exact YouTube timestamp. This is much faster and uses no
video download or frame storage.

A moment shows a play button and its timestamp instead of an image. Open one and
select **Generate still frame**, or select several moments in the Inbox or a
Session and choose **Generate stills**. Requests are queued on the capture row
and the `video:frames` worker fills them in:

- Requests are grouped by YouTube video id, so one download serves every queued
  moment from that video. The worker downloads a section around the requested
  timestamps: 8 seconds of pre- and post-roll, at most 10 minutes and 25 frames
  per section.
- If the section download fails or a timestamp falls outside the section, the
  worker retries once with a full-video download.
- Each frame burns the saved cue subtitle, is stored as WebP, and the capture
  flips from `moment` to `image`. The downloaded source is deleted as usual.
- A request that is still `queued` or `processing` is shown on the tile and the
  capture page. A failed request keeps the moment and shows **Frame failed** in
  the details, so **Generate still frame** can retry it. A `processing` row left
  behind by a crash is reset after its one-hour lease (or the configured
  `--max-runtime` plus ten minutes, when that is longer) expires. The running
  worker refreshes the lease every few minutes, so an overlapping manual run
  cannot steal a frame from a live worker.

The frame worker runs from its own cron with its own lock, so a long import does
not block queued frames and vice versa. Both still share the YouTube disk,
network, and yt-dlp cache. Install the cron and log file after a successful dry
run:

```sh
sudo install -o root -g root -m 644 \
  deploy/cron/wordkeep-video-frames /etc/cron.d/wordkeep-video-frames
sudo install -d -o wordkeep -g wordkeep -m 755 /var/log/wordkeep
sudo touch /var/log/wordkeep/video-frames.log
sudo chown wordkeep:wordkeep /var/log/wordkeep/video-frames.log
sudo chmod 640 /var/log/wordkeep/video-frames.log
```

The every-minute line processes up to two source videos for 50 minutes and
exits immediately when nothing is queued. Check the queue without downloading:

```sh
cd /opt/wordkeep
sudo -u wordkeep /usr/local/bin/bun --env-file=.env \
  apps/api/scripts/video-frames.ts --dry-run
sudo tail -f /var/log/wordkeep/video-frames.log
psql "$DATABASE_URL" -c \
  "select frame_status, count(*) from captures where kind = 'moment' group by frame_status"
```

The equivalent API routes are `GET /api/v1/video-files/youtube?url=...` for
inspection and `POST /api/v1/video-imports/youtube` to queue an import. Both
require the normal browser session cookie. The inspect response includes the
video metadata, available English tracks, the selected track, and a few cleaned
cue samples so the dialog can warn about auto captions before queueing. The
cookie jar is managed through browser-session-only
`GET/PUT/DELETE /api/v1/youtube/cookies` (the PUT body is multipart with a
`file` field); these routes are not available to `video_import` API keys.

### Import without uploading the film (Termux)

When the phone should keep the film, skip SFTP entirely. The Termux client
extracts one WebP frame per cue on the phone and uploads only those frames; the
API burns the subtitle overlay and stores the result as ordinary captures. The
`video:import` cron ignores these imports because they are `device_remote`; the
phone drives them through the remote API.

1. Create a personal API key. Sign in to the web app, open the account menu in
   the top right, choose **Termux API keys**, and select **Create key**. Copy the
   token when it appears; it is shown only once.

   For a headless setup, create the key as the service user instead:

   ```sh
   cd /opt/wordkeep/apps/api
   sudo -u wordkeep /usr/local/bin/bun --env-file=../../.env \
     scripts/create-api-key.ts --username=YOUR_NAME --label="Pixel 7"
   ```

   The token is stored only as a SHA-256 hash. The web dialog lists keys and
   revokes them immediately; the equivalent API routes are
   `GET /api/v1/api-keys` and `DELETE /api/v1/api-keys/:keyId`.

2. In Termux, install Node and FFmpeg, then copy
   `apps/api/scripts/termux-video-import.mjs` to the phone:

   ```sh
   pkg install nodejs ffmpeg
   export WORDKEEP_API_BASE=https://api.example.com
   export WORDKEEP_API_KEY=wk_...
   ```

   Before the first long run, list the subtitle tracks. This command runs on the
   phone and needs no API key:

   ```sh
   node termux-video-import.mjs tracks "/storage/emulated/0/Movies/FILM.mkv"
   ```

   The output shows the cue count, first cue, and last cue for every text track,
   marks forced or sparse tracks, and prints the recommended `--track` index. A
   full film normally has hundreds or thousands of cues across its runtime;
   forced tracks only translate signs, songs, and foreign dialogue.

3. Start an import. Without `--session`, the frames go to the Inbox:

   ```sh
   node termux-video-import.mjs import "/storage/emulated/0/Movies/FILM.mkv"
   ```

   To put the frames in a Session, pass its UUID:

   ```sh
   node termux-video-import.mjs import "/storage/emulated/0/Movies/FILM.mkv" \
     --session 123e4567-e89b-12d3-a456-426614174000
   ```

   Find the UUID in the web app: open **Sessions**, select the session, and copy
   the last part of the URL (`/sessions/<uuid>`). The API key cannot list
   sessions because it only has the `video_import` scope. For a headless setup,
   log in with curl and read `sessions[].id`:

   ```sh
   curl -s -c cookies.txt \
     -H 'content-type: application/json' \
     -d '{"email":"YOUR_EMAIL","password":"YOUR_PASSWORD"}' \
     https://api.example.com/api/v1/auth/login

   curl -s -b cookies.txt \
     'https://api.example.com/api/v1/capture-sessions?limit=20'
   ```

   If the UUID does not exist, the API returns `404 CAPTURE_SESSION_NOT_FOUND`.

   The script probes the file, skips forced and partial tracks, prefers a full
   English or default text track, extracts the SRT, and prints the selected
   track, cue count, and first and last cue before it uploads anything. Use
   `--srt FILE` for an external subtitle, `--track N` for a specific text track,
   `--offset-ms` for a sync correction, `--title` for the source title, and
   `--hardsub` (or its alias `--no-burn`) for hardsubbed films. These
   create-time options are ignored by `resume`, which uses the settings already
   stored on the server.

4. Resume, inspect, or cancel:

   ```sh
   node termux-video-import.mjs resume "/storage/emulated/0/Movies/FILM.mkv"
   node termux-video-import.mjs status "/storage/emulated/0/Movies/FILM.mkv"
   node termux-video-import.mjs cancel "/storage/emulated/0/Movies/FILM.mkv" --remove-frames
   ```

   State lives in `~/.wordkeep/video-imports`. `status` and `cancel` accept
   `--import <id>` without a video path; `resume` still needs the video path.
   `--fresh` starts a new import when an old one is saved, but an active import
   of the same film on the same device must be finished or canceled first. See
   the main README for the full option table and troubleshooting messages.

5. Watch progress from the phone or the web app. A remote import has the same
   limits as an inbox import: SDR, 1080p, text subtitles, 10,000 cues. Frames
   are capped at 8 MB each. The web progress row shows the subtitle track,
   language, and cue count chosen on the phone. Canceling with `--remove-frames`
   deletes the frames already uploaded.

If the phone loses its state file, `--import <id>` works with `status` and
`cancel`; for `resume`, pass the video path plus `--import <id>`.

Before queueing a full film, probe it and render a small frame sample:

```sh
cd /opt/wordkeep
sudo -u wordkeep /usr/local/bin/bun --env-file=.env \
  apps/api/scripts/video-inspect.ts --file La.boum.1980.mkv
sudo -u wordkeep /usr/local/bin/bun --env-file=.env \
  apps/api/scripts/video-frame-test.ts --file La.boum.1980.mkv --limit 20
```

Open the generated `index.html` on a phone and check that the subtitle is
legible, the timecode is right, and the frame is not cropped. Then queue the
import from the Session or Inbox page, choosing the embedded English track or
uploading an SRT. Run one worker pass manually:

```sh
sudo -u wordkeep /usr/local/bin/bun --env-file=.env \
  apps/api/scripts/video-import.ts --limit 1 --max-runtime 600 --pace-ms 100
```

The worker resumes from completed cue rows, so a stopped run continues where it
left off without duplicating frames. It deletes the source video only after a
run with zero failed cues. If any cue fails, the source is kept so **Retry
failed** can run later; the 07:00 cleanup pass deletes sources with failed cues
once they are 48 hours old. Canceling an import stops future cues; **Also remove
frames created so far** deletes the frames already sent to the Inbox.

Install the cron and log file after a successful manual run:

```sh
sudo install -o root -g root -m 644 \
  deploy/cron/wordkeep-video-import /etc/cron.d/wordkeep-video-import
sudo install -d -o wordkeep -g wordkeep -m 755 /var/log/wordkeep
sudo touch /var/log/wordkeep/video-import.log
sudo chown wordkeep:wordkeep /var/log/wordkeep/video-import.log
sudo chmod 640 /var/log/wordkeep/video-import.log
```

The shipped cron has two worker schedules. The every-minute line processes
imports that the owner marked **Run now**, for up to one hour, and exits
immediately when none are waiting. The 01:00 line processes the next active
import for up to five hours. Both use `flock`, `nice`, and `ionice` so the API,
PostgreSQL, and RustFS stay responsive, and the nightly line waits up to 60
seconds for the lock so the quick every-minute check cannot take its window. A
film of about 1,000 cues takes 20–25 minutes. A third pass at 07:00 deletes
source videos kept for failed cues after 48 hours, including YouTube work
folders under `YOUTUBE_WORK_DIR`. Completed YouTube imports delete their own
download as soon as the last cue succeeds. The worker also uses the persistent
`YOUTUBE_DENO_DIR` and `YOUTUBE_CACHE_DIR` between runs; the API inspections use
temporary copies because systemd gives the API a private `/tmp`. Monitor it
with:

```sh
sudo tail -f /var/log/wordkeep/video-import.log
psql "$DATABASE_URL" -c \
  "select status, total_cues, processed_cues, failed_cues from video_imports order by created_at desc"
```

To pause video work, move `/etc/cron.d/wordkeep-video-import` and
`/etc/cron.d/wordkeep-video-frames` out of `/etc/cron.d`. Queued imports and
**Run now** requests stay queued, and queued frame requests stay queued too.
Unreferenced files in the drop folder are never deleted automatically; only
sources recorded by an import are cleaned up. Frame images live in the normal
capture bucket and are covered by the existing media cleanup and R2 sync jobs.

## Review OCR suggestions

The background job leaves weak or noisy readings as `suggested` rows instead of
writing them into Context. The review tool turns that queue into a local page,
so you can check the screenshot, accept or edit the reading, and move to the
next capture without opening each capture page.

The tool reads the queue from Postgres and serves the display image through its
own loopback server. It does not run OCR. Accepting a reading calls the same
capture service as the capture page, so `context_source` becomes `manual` and
`ocr_status` becomes `skipped`; dismissing sets `ocr_status` to `dismissed`.
Every action can be undone for 60 seconds, and the page polls the queue every
2.5 seconds so work done on another device disappears from the list.

Start it in read-only mode first to check the queue, images, and links:

```sh
cd /opt/wordkeep
sudo -u wordkeep /usr/local/bin/bun --env-file=.env \
  apps/api/scripts/ocr-review.ts --read-only
```

Start the writable server in the background and keep the log:

```sh
cd /opt/wordkeep
sudo -u wordkeep bash -c 'setsid nohup /usr/local/bin/bun --env-file=.env \
  apps/api/scripts/ocr-review.ts >> /var/log/wordkeep/ocr-review.log 2>&1 &'
sudo tail -n 3 /var/log/wordkeep/ocr-review.log
```

The server binds `127.0.0.1:4319` and prints a URL with a random access token.
Open it through an SSH tunnel from your workstation:

```sh
ssh -N -L 4319:127.0.0.1:4319 jakarta
```

Then open the printed `http://localhost:4319/?t=...` URL. The token changes when
the server restarts unless you pass `--token` or set `OCR_REVIEW_TOKEN`.

Stop the server when the queue is empty:

```sh
sudo pkill -f 'apps/api/scripts/ocr-review.ts'
```

## Install host files

```sh
sudo install -o root -g root -m 644 deploy/systemd/wordkeep-api.service /etc/systemd/system/
sudo install -o root -g root -m 440 deploy/sudoers/wordkeep-api /etc/sudoers.d/wordkeep-api
sudo install -o root -g root -m 644 deploy/logrotate/wordkeep /etc/logrotate.d/wordkeep
sudo install -o root -g root -m 644 deploy/cron/wordkeep-media-cleanup /etc/cron.d/wordkeep-media-cleanup
sudo install -o root -g root -m 644 deploy/cron/wordkeep-r2-sync /etc/cron.d/wordkeep-r2-sync
sudo install -o root -g root -m 644 deploy/cron/wordkeep-video-import /etc/cron.d/wordkeep-video-import
sudo install -o root -g root -m 644 deploy/cron/wordkeep-video-frames /etc/cron.d/wordkeep-video-frames
sudo install -o root -g root -m 755 deploy/scripts/update-ytdlp.sh /usr/local/sbin/wordkeep-update-ytdlp
sudo install -o root -g root -m 644 deploy/cron/wordkeep-ytdlp-update /etc/cron.d/wordkeep-ytdlp-update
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

PostgreSQL listens on `127.0.0.1:5432`; do not expose ports 5432, 3100, 9000,
or 9001.

Production runs on a Tencent Cloud CVM. UFW alone is not enough: the cloud
security group must also allow inbound TCP 80 and 443 from `0.0.0.0/0`, or Caddy
is unreachable from the internet even though it listens locally.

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

The deploy user needs only the sudoers rule in this directory. Database, S3, and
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
