#!/usr/bin/env bash
# Samsung Tizen package: scripts/wgt.sh <output.wgt>
# Needs the Tizen CLI (`tizen`, in Tizen Studio's tools/ide/bin) and a security profile made in Tizen Studio's Certificate
# Manager: a Samsung author certificate and a distributor certificate that lists the TV's DUID. PROFILE names the
# profile (default: the active one). Install with `tizen install -n <file> -t <device>` after `sdb connect <tv-ip>`.
set -euo pipefail
W=$(cd "$(dirname "$0")/.." && pwd); ROOT=$(cd "$W/../.." && pwd); TO=$(cd "$(dirname "${1:?output .wgt}")" && pwd)/$(basename "$1")
command -v tizen >/dev/null || { echo "tizen not found: install Tizen Studio and put tools/ide/bin on PATH" >&2; exit 1; }
cd "$W" && pnpm run build:tizen > /dev/null
# The build holds only Tizen's code and passes the Chromium 68 syntax gate.
(cd "$ROOT" && node tests/build-contents.ts tizen && bash scripts/es-check.sh tizen) > /dev/null
D=$W/dist/tizen
[ -f "$D/config.xml" ] && [ -f "$D/index.html" ] && [ -f "$D/icon.png" ] || { echo "dist/tizen lacks config.xml, index.html or icon.png" >&2; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
# The package's source holds only the build: the log and the output sit beside it.
mkdir "$TMP/src" && cp -R "$D/." "$TMP/src/"
tizen package -t wgt ${PROFILE:+-s "$PROFILE"} -o "$TMP/out" -- "$TMP/src" > "$TMP/package.log" 2>&1 || { tail -20 "$TMP/package.log"; exit 1; }
WGT=$(ls "$TMP"/out/*.wgt | head -1)
# Signed: author and distributor signatures are in the package. The listing is read whole: grep -q would close the pipe.
L=$(unzip -l "$WGT")
grep -q 'author-signature.xml' <<<"$L" && grep -q 'signature1.xml' <<<"$L" || { echo "the package is not signed" >&2; exit 1; }
cp "$WGT" "$TO"; ls -lh "$TO" | awk '{print $5}'
