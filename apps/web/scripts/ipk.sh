#!/usr/bin/env bash
# LG webOS package: scripts/ipk.sh <output.ipk>
# Needs the webOS CLI (`ares-package`, npm package @webos-tools/cli). Install on a TV in Developer Mode with
# `ares-setup-device` then `ares-install -d <device> <file>`. webOS needs no signing for developer installs; the LG
# Seller Lounge signs store builds.
set -euo pipefail
W=$(cd "$(dirname "$0")/.." && pwd); ROOT=$(cd "$W/../.." && pwd); TO=$(cd "$(dirname "${1:?output .ipk}")" && pwd)/$(basename "$1")
command -v ares-package >/dev/null || { echo "ares-package not found: npm install -g @webos-tools/cli" >&2; exit 1; }
cd "$W" && pnpm run build:webos > /dev/null
(cd "$ROOT" && node tests/build-contents.ts webos && bash scripts/es-check.sh webos) > /dev/null
D=$W/dist/webos
[ -f "$D/appinfo.json" ] && [ -f "$D/index.html" ] && [ -f "$D/icon.png" ] || { echo "dist/webos lacks appinfo.json, index.html or icon.png" >&2; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
ares-package --no-minify -o "$TMP" "$D" > "$TMP/package.log" 2>&1 || { tail -20 "$TMP/package.log"; exit 1; }
cp "$(ls "$TMP"/*.ipk | head -1)" "$TO"; ls -lh "$TO" | awk '{print $5}'
