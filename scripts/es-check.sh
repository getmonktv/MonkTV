#!/usr/bin/env bash
# Q1/step 12: syntax + feature checks on every emitted chunk, third-party included.
set -euo pipefail
cd "$(dirname "$0")/.."
ES=node_modules/.bin/es-check
echo "== dist (every package in packages/*): ES2017; import() is kept on purpose (lazy peers)"
$ES es2017 --module --checkFeatures --ignore DynamicImport "packages/*/dist/**/*.js"
for t in tizen webos; do
  echo "== fixture $t: ES2017, classic scripts (plugin-legacy). Polyfillable APIs are covered by the core-js chunk;"
  echo "   BigInt is only referenced by core-js feature detection (a BigInt literal would fail the ES2017 parse)."
  $ES es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt "fixtures/apps/$t/dist/assets/*.js"
done
for a in web web-video-only; do
  # Fallback documented in docs/decisions.md: --checkBrowser with "chrome >= 68, safari >= 15" maps to ES2018 and rejects
  # import(), which the web build needs; es2020 --module is the closest check that parses import().
  echo "== fixture $a: ES2020 module syntax; runtime APIs that core-js can polyfill are not counted"
  $ES es2020 --module --checkFeatures --ignorePolyfillable=core-js "fixtures/apps/$a/dist/assets/*.js"
done
# IPTV app (DESIGN §7.3, R-stack §1.3): TV chunks and both worker files are classic scripts for Chromium 68 with the
# core-js polyfills that plugin-legacy (UI) or the explicit core-js imports (worker) provide; web chunks are ES modules.
for t in tizen webos; do
  echo "== iptv app $t: ES2017 classic chunks + data-worker.js + epg-addon.js (core-js polyfillable APIs not counted)"
  $ES es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt "apps/iptv/web/dist/$t/assets/*.js" "apps/iptv/web/dist/$t/data-worker.js" "apps/iptv/web/dist/$t/epg-addon.js"
done
echo "== iptv app web: ES2020 module chunks; data-worker.js + epg-addon.js ES2017 classic"
$ES es2020 --module --checkFeatures --ignorePolyfillable=core-js "apps/iptv/web/dist/web/assets/*.js"
$ES es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt "apps/iptv/web/dist/web/data-worker.js" "apps/iptv/web/dist/web/epg-addon.js"
