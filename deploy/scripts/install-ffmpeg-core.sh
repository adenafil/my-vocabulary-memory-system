#!/usr/bin/env bash
#
# Install the pinned ffmpeg.wasm core used by the phone importer for reading
# embedded subtitles. The wasm binary is about 30.7 MiB, which is above the
# 25 MiB per-file limit on Cloudflare Pages, so it is served by Caddy from the
# API origin instead of the Vite bundle.
#
# Usage:
#   sudo deploy/scripts/install-ffmpeg-core.sh
#
# Override FFMPEG_CORE_VERSION or FFMPEG_CORE_ROOT for a staged install.
set -euo pipefail

VERSION="${FFMPEG_CORE_VERSION:-0.12.10}"
INSTALL_ROOT="${FFMPEG_CORE_ROOT:-/opt/wordkeep/static/ffmpeg}"
BASE_URL="${FFMPEG_CORE_BASE_URL:-https://cdn.jsdelivr.net/npm/@ffmpeg/core@${VERSION}/dist/umd}"
DEST="${INSTALL_ROOT}/${VERSION}"

# Pin the exact bytes. Update these together with VERSION.
declare -A CHECKSUMS=(
  ["ffmpeg-core.js"]="b266ab5b952555881dd6310663986994a182acb2b7ff25cf10a25f7a37ac2b21"
  ["ffmpeg-core.wasm"]="9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7"
)

if [[ "${EUID}" -eq 0 ]]; then
  SUDO=()
else
  SUDO=(sudo)
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

for file in ffmpeg-core.js ffmpeg-core.wasm; do
  echo "Downloading ${BASE_URL}/${file}"
  curl -fsSL --retry 3 --retry-delay 2 -o "${tmp}/${file}" "${BASE_URL}/${file}"

  actual="$(sha256sum "${tmp}/${file}" | awk '{print $1}')"
  expected="${CHECKSUMS[$file]}"
  if [[ "${actual}" != "${expected}" ]]; then
    echo "Checksum mismatch for ${file}" >&2
    echo "  expected: ${expected}" >&2
    echo "  actual:   ${actual}" >&2
    exit 1
  fi
done

"${SUDO[@]}" install -d -o root -g root -m 755 "${DEST}"
for file in ffmpeg-core.js ffmpeg-core.wasm; do
  "${SUDO[@]}" install -o root -g root -m 644 "${tmp}/${file}" "${DEST}/${file}"
done

echo "Installed ffmpeg-core ${VERSION} in ${DEST}"
echo "Set VITE_FFMPEG_CORE_URL=https://api.wordkeep.my.id/static/ffmpeg/${VERSION} in the Pages build."
