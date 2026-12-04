#!/usr/bin/env bash
# Syntax and feature check of every emitted web/TV chunk, third-party code included.
# TV chunks are classic scripts for Chromium 68 with plugin-legacy's core-js polyfills; web chunks are ES modules.
set -euo pipefail
cd "$(dirname "$0")/.."
ES=node_modules/.bin/es-check
for t in tizen webos vidaa; do
  echo "== $t: ES2017 classic chunks (core-js polyfillable APIs not counted)"
  $ES es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt "apps/web/dist/$t/assets/*.js"
done
echo "== web: ES2020 module chunks"
$ES es2020 --module --checkFeatures --ignorePolyfillable=core-js "apps/web/dist/web/assets/*.js"
echo "== desktop: ES2020 module chunks"
$ES es2020 --module --checkFeatures --ignorePolyfillable=core-js "apps/web/dist/desktop/assets/*.js"
