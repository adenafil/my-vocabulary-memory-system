#!/usr/bin/env bash
#
# Keep the standalone yt-dlp binary current. YouTube changes its player
# frequently, and an old release can fail to solve the player's JavaScript
# challenge, which makes every format look unavailable.
#
# Run it as root from cron, for example:
#   15 4 * * 0 root /usr/local/sbin/wordkeep-update-ytdlp
#
# The running API and cron workers resolve YTDLP_PATH for every invocation, so
# the new binary is used on the next import without restarting a service.
set -euo pipefail

BINARY="${YTDLP_BINARY:-/usr/local/bin/yt-dlp}"
BACKUP_DIR="${YTDLP_BACKUP_DIR:-/root}"
LOG_FILE="${YTDLP_UPDATE_LOG:-/var/log/wordkeep/ytdlp-update.log}"
RELEASE_URL="${YTDLP_RELEASE_URL:-https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp}"
KEEP_BACKUPS="${YTDLP_KEEP_BACKUPS:-3}"

mkdir -p "$(dirname "$LOG_FILE")"
touch "$LOG_FILE"
chown wordkeep:wordkeep "$LOG_FILE" 2>/dev/null || true
chmod 640 "$LOG_FILE" 2>/dev/null || true
exec >>"$LOG_FILE" 2>&1

current="$("$BINARY" --version 2>/dev/null || true)"
echo "[$(date -Is)] checking yt-dlp (installed: ${current:-missing})"

temporary="$(mktemp "${BINARY%/*}/.yt-dlp.XXXXXX")"
trap 'rm -f "$temporary"' EXIT

curl -fsSL --retry 3 --retry-delay 5 -o "$temporary" "$RELEASE_URL"
chmod 755 "$temporary"

latest="$("$temporary" --version)"
if [[ ! "$latest" =~ ^[0-9]{4}\.[0-9]{2}\.[0-9]{2} ]]; then
  echo "[$(date -Is)] refusing to install unexpected yt-dlp version: $latest" >&2
  exit 1
fi

if [[ "$latest" == "$current" ]]; then
  echo "[$(date -Is)] yt-dlp $current is already current"
  exit 0
fi

backup="${BACKUP_DIR}/yt-dlp.bak-${current:-unknown}"
if [[ -n "$current" ]]; then
  cp -a "$BINARY" "$backup"
fi
mv "$temporary" "$BINARY"
trap - EXIT
echo "[$(date -Is)] updated yt-dlp ${current:-missing} -> $latest (backup: $backup)"
echo "[$(date -Is)] the API and workers use the new binary on their next yt-dlp run"

mapfile -t backups < <(ls -1t "${BACKUP_DIR}"/yt-dlp.bak-* 2>/dev/null || true)
if (( ${#backups[@]} > KEEP_BACKUPS )); then
  rm -f "${backups[@]:KEEP_BACKUPS}"
fi
