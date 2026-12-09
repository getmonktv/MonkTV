#!/usr/bin/env bash
# Release APK (debug signature, for tests): scripts/apk.sh <output.apk>
# TV=1 (default) builds the TV variant, which also installs on phones; TV=0 the phone variant.
# Needs ANDROID_HOME (Android SDK), a JDK 17 (JAVA_HOME or on PATH) and the TMDB key (MONKTV_TMDB_KEY in
# <repo>/.env.local; NO_TMDB=1 builds without it, on Cinemeta). Optional: ABIS (default armeabi-v7a,arm64-v8a),
# WORKERS (default 2), OUT (logs; default <repo>/.build), MONKTV_TRAILER_EMBED=1 (store builds: YouTube's player only).
set -euo pipefail
N=$(cd "$(dirname "$0")/.." && pwd); ROOT=$(cd "$N/../.." && pwd); TO=$(cd "$(dirname "${1:?output .apk}")" && pwd)/$(basename "$1")
OUT=${OUT:-$ROOT/.build}; WORKERS=${WORKERS:-2}; ABIS=${ABIS:-armeabi-v7a,arm64-v8a}
: "${ANDROID_HOME:?set ANDROID_HOME to the Android SDK}"
node "$ROOT/scripts/tmdb-key.ts" || [ "${NO_TMDB:-}" = 1 ] || { echo "No TMDB key: put MONKTV_TMDB_KEY in $ROOT/.env.local, or set NO_TMDB=1 to build on Cinemeta."; exit 1; }
for v in $(env | sed -n 's/^\(EXPO_PUBLIC_MONKTV_[A-Z0-9_]*\)=.*/\1/p'); do unset "$v"; done # no test switch
export CI=1 NODE_ENV=production EXPO_NO_TELEMETRY=1 METRO_MAX_WORKERS=$WORKERS CMAKE_BUILD_PARALLEL_LEVEL=$WORKERS
if [ "${TV:-1}" = 1 ]; then export EXPO_TV=1; else unset EXPO_TV; fi
mkdir -p "$OUT"
cd "$N" && nice -n 15 npx expo prebuild -p android --clean --no-install > "$OUT/apk-prebuild.log" 2>&1 || { tail -15 "$OUT/apk-prebuild.log"; exit 1; }
cd android && nice -n 15 ./gradlew :app:assembleRelease -PreactNativeArchitectures="$ABIS" --max-workers="$WORKERS" --no-daemon --console=plain > "$OUT/apk-gradle.log" 2>&1 \
  || { grep -E "^e: |What went wrong" -A5 "$OUT/apk-gradle.log" | head -20; exit 1; }
APK=app/build/outputs/apk/release/app-release.apk
# Only Android's engine: no web engines, mpv, expo-video or test switches in it; no trailer extraction with
# MONKTV_TRAILER_EMBED=1; no WebView in the TV build (its trailers are extracted, or none in a store build).
python3 -I - "$APK" <<'PY'
import os, re, sys, zipfile
z = zipfile.ZipFile(sys.argv[1]); js = z.read('assets/index.android.bundle'); names = z.namelist()
# Not react-native-webview: apps/native's package.json is in the bundle for its version.
bad = [b.decode() for b in (b'hls.js', b'mpegts', b'ExpoVideo', b'EXPO_PUBLIC_MONKTV') if b in js]
bad += ['react-native-web'] if re.search(rb'react-native-web(?!view)', js) else []
mpv = any('libmpv' in n or 'cacert' in n for n in names)
direct = b'youtubei/v1/player' in js
trailers = 'extracted' if direct else 'YouTube player only' if b'RNCWebView' in js else 'none'
print('ABIs:', sorted({n.split('/')[1] for n in names if n.startswith('lib/')}), '| foreign code:', bad or 'none', '| mpv:', mpv,
      '| trailers:', trailers)
embed, tv = os.environ.get('MONKTV_TRAILER_EMBED') == '1', os.environ.get('EXPO_TV') == '1'
wrong = (direct and embed) or (tv and b'RNCWebView' in js) or ((trailers == 'none') != (tv and embed))
sys.exit(1 if bad or mpv or wrong else 0)
PY
unzip -p "$APK" assets/index.android.bundle | node "$ROOT/scripts/tmdb-key.ts" - || [ "${NO_TMDB:-}" = 1 ] || exit 1
cp "$APK" "$TO"; ls -lh "$TO" | awk '{print $5}'
