#!/usr/bin/env bash
# Unsigned IPA of the iPhone/iPad app (sign it before installing): scripts/ipa.sh <output.ipa>
# Needs Xcode (xcode-select, or DEVELOPER_DIR) and CocoaPods, and the TMDB key (MONKTV_TMDB_KEY in <repo>/.env.local;
# NO_TMDB=1 builds without it, on Cinemeta). Optional: WORKERS (default 3), OUT (logs and derived data; default
# <repo>/.build), MONKTV_TRAILER_EMBED=1 (store builds: YouTube's player only).
set -euo pipefail
N=$(cd "$(dirname "$0")/.." && pwd); ROOT=$(cd "$N/../.." && pwd); TO=$(cd "$(dirname "${1:?output .ipa}")" && pwd)/$(basename "$1")
OUT=${OUT:-$ROOT/.build}; WORKERS=${WORKERS:-3}
node "$ROOT/scripts/tmdb-key.ts" || [ "${NO_TMDB:-}" = 1 ] || { echo "No TMDB key: put MONKTV_TMDB_KEY in $ROOT/.env.local, or set NO_TMDB=1 to build on Cinemeta."; exit 1; }
for v in $(env | sed -n 's/^\(EXPO_PUBLIC_MONKTV_[A-Z0-9_]*\)=.*/\1/p'); do unset "$v"; done # no test switch
unset EXPO_TV
export LANG=en_US.UTF-8 CI=1 NODE_ENV=production EXPO_NO_TELEMETRY=1 COCOAPODS_DISABLE_STATS=true METRO_MAX_WORKERS=$WORKERS
mkdir -p "$OUT"
cd "$N" && nice -n 15 npx expo prebuild -p ios --clean --no-install > "$OUT/ipa-prebuild.log" 2>&1 || { tail -15 "$OUT/ipa-prebuild.log"; exit 1; }
cd ios && nice -n 15 pod install > "$OUT/ipa-pods.log" 2>&1 || { tail -15 "$OUT/ipa-pods.log" | cut -c1-200; exit 1; }
nice -n 15 xcodebuild -workspace MonkTV.xcworkspace -scheme MonkTV -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
  -derivedDataPath "$OUT/derived" -jobs "$WORKERS" CODE_SIGNING_ALLOWED=NO COMPILER_INDEX_STORE_ENABLE=NO ${XCODE_CACHE:+COMPILATION_CACHE_ENABLE_CACHING=YES "COMPILATION_CACHE_CAS_PATH=$XCODE_CACHE"} build > "$OUT/ipa-xcode.log" 2>&1 \
  || { grep -E "error:|Undefined symbol|duplicate symbol" "$OUT/ipa-xcode.log" | sed "s|.*/node_modules/||" | cut -c1-300 | sort -u | head; exit 1; }
APP=$OUT/derived/Build/Products/Release-iphoneos/MonkTV.app
echo "built: $(du -sh "$APP" | cut -f1), $(lipo -archs "$APP/MonkTV")"
# Only the iOS engine (mpv, with its root certificates): no react-native-video, web engines or test switches; no
# trailer extraction with MONKTV_TRAILER_EMBED=1.
python3 -I - "$APP" <<'PY'
import os, re, sys
js = open(os.path.join(sys.argv[1], 'main.jsbundle'), 'rb').read()
# Not react-native-webview: apps/native's package.json is in the bundle for its version.
bad = [b.decode() for b in (b'hls.js', b'mpegts', b'EXPO_PUBLIC_MONKTV') if b in js]
bad += ['react-native-web'] if re.search(rb'react-native-web(?!view)', js) else []
walk = list(os.walk(sys.argv[1]))
pem = sum(f == 'cacert.pem' for _, _, fs in walk for f in fs)
video = any('RCTVideo' in d for d, _, _ in walk)
direct = b'youtubei/v1/player' in js
print('foreign code:', bad or 'none', '| root certificates:', pem, '| react-native-video:', video,
      '| trailers:', 'extracted' if direct else 'YouTube player only')
sys.exit(1 if bad or not pem or video or (direct and os.environ.get('MONKTV_TRAILER_EMBED') == '1') else 0)
PY
node "$ROOT/scripts/tmdb-key.ts" "$APP/main.jsbundle" || [ "${NO_TMDB:-}" = 1 ] || exit 1
rm -rf "$OUT/ipa-app" && mkdir -p "$OUT/ipa-app/Payload" && cp -R "$APP" "$OUT/ipa-app/Payload/"
(cd "$OUT/ipa-app" && zip -qry new.ipa Payload) && mv "$OUT/ipa-app/new.ipa" "$TO"
ls -lh "$TO" | awk '{print $5}'; /usr/libexec/PlistBuddy -c 'Print :MinimumOSVersion' "$APP/Info.plist" | sed 's/^/iOS at least /'
