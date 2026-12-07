#!/usr/bin/env bash
# Release .vpkg for Vega OS (Fire TV): scripts/vpkg.sh [output-dir]
# Needs the Vega SDK (`vega` on PATH or in ~/vega/bin; no Amazon login) and the TMDB key (MONKTV_TMDB_KEY in
# <repo>/.env.local; NO_TMDB=1 builds without it, on Cinemeta). Writes <output-dir>/monktv_<arch>.vpkg for aarch64 and
# armv7 (Fire TV devices; the Vega Virtual Device on a Mac is aarch64). Install: vega run-app <vpkg> (on a device in
# developer mode, or the Vega Virtual Device).
set -euo pipefail
V=$(cd "$(dirname "$0")/.." && pwd); ROOT=$(cd "$V/../.." && pwd); TO=${1:-$ROOT/.build}
command -v vega >/dev/null || export PATH="$HOME/vega/bin:$PATH"
command -v vega >/dev/null || { echo "No Vega SDK: install it (docs/handoff.md, Vega OS)."; exit 1; }
node "$ROOT/apps/native/scripts/tmdb-key.ts" || [ "${NO_TMDB:-}" = 1 ] || { echo "No TMDB key: put MONKTV_TMDB_KEY in $ROOT/.env.local, or set NO_TMDB=1 to build on Cinemeta."; exit 1; }
mkdir -p "$TO"
# Allo and its licence beside the app (docs/design.md › Type); main.ts configures no font until Vega draws them.
mkdir -p "$V/assets/fonts" && cp "$ROOT"/packages/app/fonts/{Allo-Regular,Allo-Medium,Allo-SemiBold,Allo-Bold}.otf "$ROOT/packages/app/fonts/OFL.txt" "$V/assets/fonts/"
cd "$V" && npx react-native build-vega --build-type Release > "$TO/vpkg.log" 2>&1 || { grep -iE "^error|error:" "$TO/vpkg.log" | head -20; exit 1; }
# Only Vega's engine: no web engines, Expo modules or WebView in the bundle.
B=build/lib/rn-bundles/Release/index.bundle
! grep -qE "hls\.js|mpegts|ExpoModulesCore|RNCWebView" "$B" || { echo "Foreign code in $B"; exit 1; }
for a in aarch64 armv7; do cp "build/$a-release/vega_$a.vpkg" "$TO/monktv_$a.vpkg"; done
ls -la "$TO"/monktv_*.vpkg
