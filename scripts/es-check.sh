#!/usr/bin/env bash
# Q1/step 12: syntax + feature checks on every emitted chunk, third-party included.
set -euo pipefail
cd "$(dirname "$0")/.."
ES=node_modules/.bin/es-check
# IPTV app: TV chunks and both worker files are classic scripts for Chromium 68 with the
# core-js polyfills that plugin-legacy (UI) or the explicit core-js imports (worker) provide; web chunks are ES modules.
for t in tizen webos; do
  echo "== iptv app $t: ES2017 classic chunks + data-worker.js + epg-addon.js (core-js polyfillable APIs not counted)"
  $ES es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt "apps/iptv/web/dist/$t/assets/*.js" "apps/iptv/web/dist/$t/data-worker.js" "apps/iptv/web/dist/$t/epg-addon.js"
done
echo "== iptv app web: ES2020 module chunks; data-worker.js + epg-addon.js ES2017 classic"
$ES es2020 --module --checkFeatures --ignorePolyfillable=core-js "apps/iptv/web/dist/web/assets/*.js"
$ES es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt "apps/iptv/web/dist/web/data-worker.js" "apps/iptv/web/dist/web/epg-addon.js"
# The app (apps/web): TV chunks are classic scripts for Chromium 68 with plugin-legacy's core-js polyfills; web chunks
# are ES modules.
for t in tizen webos; do
  echo "== app $t: ES2017 classic chunks (core-js polyfillable APIs not counted)"
  $ES es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt "apps/web/dist/$t/assets/*.js"
done
echo "== app web: ES2020 module chunks"
$ES es2020 --module --checkFeatures --ignorePolyfillable=core-js "apps/web/dist/web/assets/*.js"
