#!/usr/bin/env bash
# Syntax and feature check of every emitted web/TV chunk, third-party code included: of the targets named, or of all.
# TV chunks are classic scripts with plugin-legacy's core-js polyfills (webOS: ES5 for Chromium 38; Tizen, VIDAA:
# ES2017 for Chromium 68); web chunks are ES modules.
set -euo pipefail
cd "$(dirname "$0")/.."
ES=node_modules/.bin/es-check
# shellcheck disable=SC2068 # target names are single words
for t in ${@:-tizen webos vidaa web desktop}; do
  case $t in
    webos)
      # ES5 syntax for webOS 3's parser (Chromium 38 has typed arrays, Map, Promise…; APIs are feature-detected).
      echo "== webos: ES5 classic chunks (webOS 3, Chromium 38)"
      $ES es5 "apps/web/dist/webos/assets/*.js"
      ;;
    tizen | vidaa)
      echo "== $t: ES2017 classic chunks (core-js polyfillable APIs not counted)"
      $ES es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt "apps/web/dist/$t/assets/*.js"
      ;;
    *)
      echo "== $t: ES2020 module chunks"
      $ES es2020 --module --checkFeatures --ignorePolyfillable=core-js "apps/web/dist/$t/assets/*.js"
      ;;
  esac
done
