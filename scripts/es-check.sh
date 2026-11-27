#!/usr/bin/env bash
# Q1/step 12: syntax + feature checks on every emitted chunk, third-party included.
set -euo pipefail
cd "$(dirname "$0")/.."
ES=node_modules/.bin/es-check
echo "== dist (core, web, subs-ass): ES2017; import() is kept on purpose (lazy peers)"
$ES es2017 --module --checkFeatures --ignore DynamicImport "packages/core/dist/**/*.js" "packages/web/dist/**/*.js" "packages/subs-ass/dist/**/*.js"
for t in tizen webos; do
  echo "== fixture $t: ES2017, classic scripts (plugin-legacy). Polyfillable APIs are covered by the core-js chunk;"
  echo "   BigInt is only referenced by core-js feature detection (a BigInt literal would fail the ES2017 parse)."
  $ES es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt "fixtures/apps/$t/dist/assets/*.js"
done
for a in web web-video-only; do
  # Fallback documented in DECISIONI.md: --checkBrowser with "chrome >= 68, safari >= 15" maps to ES2018 and rejects
  # import(), which the web build needs; es2020 --module is the closest check that parses import().
  echo "== fixture $a: ES2020 module syntax; runtime APIs that core-js can polyfill are not counted"
  $ES es2020 --module --checkFeatures --ignorePolyfillable=core-js "fixtures/apps/$a/dist/assets/*.js"
done
