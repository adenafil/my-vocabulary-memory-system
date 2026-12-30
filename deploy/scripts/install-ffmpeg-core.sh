#!/usr/bin/env bash
#
# Install the pinned ffmpeg.wasm core used by the phone importer for reading
# embedded subtitles. The wasm binary is about 33.1 MiB, which is above the
# 25 MiB per-file limit on Cloudflare Pages, so it is served by Caddy from the
# API origin instead of the Vite bundle.
#
# Usage:
#   sudo deploy/scripts/install-ffmpeg-core.sh
#
# Override FFMPEG_CORE_VERSION or FFMPEG_CORE_ROOT for a staged install.
set -euo pipefail

VERSION="${FFMPEG_CORE_VERSION:-0.13.0}"
INSTALL_ROOT="${FFMPEG_CORE_ROOT:-/opt/wordkeep/static/ffmpeg}"
# @ffmpeg/ffmpeg loads its worker as a module worker. The UMD core cannot be
# dynamically imported from that worker, so install the ESM build.
BASE_URL="${FFMPEG_CORE_BASE_URL:-https://cdn.jsdelivr.net/npm/@ffmpeg/core@${VERSION}/dist/esm}"
DEST="${INSTALL_ROOT}/${VERSION}/esm"

# Pin the exact bytes. Update these together with VERSION.
declare -A CHECKSUMS=(
  ["ffmpeg-core.js"]="3768cf6956aed622263e073851e8fbda70fc18edf6b4daa66d04ae55ed262b5f"
  ["ffmpeg-core.wasm"]="835a6df221f059011db44c2d3a77bdfc3028518e505e9deb05c380ccc6fd5996"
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
echo "Set VITE_FFMPEG_CORE_URL=https://api.wordkeep.my.id/static/ffmpeg/${VERSION}/esm in the Pages build."
