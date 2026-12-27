#!/usr/bin/env bash
# The Apple TV app: scripts/tvos.sh <output.ipa | output.app>
# .ipa: unsigned, for an Apple TV (sign it before installing); .app: for the tvOS Simulator (this Mac's architecture),
# signed to run locally: without the simulated entitlements the keychain refuses the app and no source can be saved.
# Needs Xcode with its tvOS platform (xcodebuild -downloadPlatform tvOS; xcode-select, or DEVELOPER_DIR), CocoaPods and
# the TMDB key (MONKTV_TMDB_KEY in <repo>/.env.local; NO_TMDB=1 builds without it, on Cinemeta). Optional: WORKERS
# (default 3), OUT (logs and derived data; default <repo>/.build).
set -euo pipefail
N=$(cd "$(dirname "$0")/.." && pwd); ROOT=$(cd "$N/../.." && pwd); TO=$(cd "$(dirname "${1:?output .ipa or .app}")" && pwd)/$(basename "$1")
OUT=${OUT:-$ROOT/.build}; WORKERS=${WORKERS:-3}
case "$TO" in
  *.ipa) SDK=appletvos; DEST='generic/platform=tvOS'; ARGS=(CODE_SIGNING_ALLOWED=NO) ;;
  *.app) SDK=appletvsimulator; DEST='generic/platform=tvOS Simulator'; ARGS=("ARCHS=$(uname -m)" CODE_SIGN_IDENTITY=-) ;;
  *) echo "The output ends in .ipa (Apple TV) or .app (tvOS Simulator)."; exit 1 ;;
esac
node "$ROOT/scripts/tmdb-key.ts" || [ "${NO_TMDB:-}" = 1 ] || { echo "No TMDB key: put MONKTV_TMDB_KEY in $ROOT/.env.local, or set NO_TMDB=1 to build on Cinemeta."; exit 1; }
for v in $(env | sed -n 's/^\(EXPO_PUBLIC_MONKTV_[A-Z0-9_]*\)=.*/\1/p'); do unset "$v"; done # no test switch
export EXPO_TV=1 LANG=en_US.UTF-8 CI=1 NODE_ENV=production EXPO_NO_TELEMETRY=1 COCOAPODS_DISABLE_STATS=true METRO_MAX_WORKERS=$WORKERS
mkdir -p "$OUT"
cd "$N" && nice -n 15 npx expo prebuild -p ios --clean --no-install > "$OUT/tvos-prebuild.log" 2>&1 || { tail -15 "$OUT/tvos-prebuild.log"; exit 1; }
cd ios && nice -n 15 pod install > "$OUT/tvos-pods.log" 2>&1 || { tail -15 "$OUT/tvos-pods.log" | cut -c1-200; exit 1; }
nice -n 15 xcodebuild -workspace MonkTV.xcworkspace -scheme MonkTV -configuration Release -sdk "$SDK" -destination "$DEST" \
  -derivedDataPath "$OUT/tvos-derived" -jobs "$WORKERS" "${ARGS[@]}" COMPILER_INDEX_STORE_ENABLE=NO ${XCODE_CACHE:+COMPILATION_CACHE_ENABLE_CACHING=YES "COMPILATION_CACHE_CAS_PATH=$XCODE_CACHE"} build \
  > "$OUT/tvos-xcode.log" 2>&1 || { grep -E "error:|Undefined symbol|duplicate symbol" "$OUT/tvos-xcode.log" | sed "s|.*/node_modules/||" | cut -c1-300 | sort -u | head; exit 1; }
APP=$OUT/tvos-derived/Build/Products/Release-$SDK/MonkTV.app
echo "built: $(du -sh "$APP" | cut -f1), $(lipo -archs "$APP/MonkTV")"
# Only what an Apple TV runs: AVPlayer and mpv (with its root certificates); no react-native-video, web engines, web
# views, Liquid Glass, system tab bar, voice search, Android TV's launcher row or phone input, or test switches.
python3 -I - "$APP" <<'PY'
import os, re, sys
js = open(os.path.join(sys.argv[1], 'main.jsbundle'), 'rb').read()
# Not react-native-webview: apps/native's package.json is in the bundle for its version.
# Not expo-video nor the trailer extraction: TV builds play trailers (tests/build-contents.ts keeps the full lists).
marks = (rb'hls\.js', b'mpegts', rb'react-native-web(?!view)', b'EXPO_PUBLIC_MONKTV', b'ExpoGlassEffect',
         b'RNSTabsHost', b'ExpoSpeechRecognition', b'ExpoBrightness', b'RNCWebView', b'MonkPhoneInput',
         b'monktv://title/')
bad = [m.decode() for m in marks if re.search(m, js)]
walk = list(os.walk(sys.argv[1]))
pem = sum(f == 'cacert.pem' for _, _, fs in walk for f in fs)
video = any('RCTVideo' in d for d, _, _ in walk)
print('foreign code:', bad or 'none', '| root certificates:', pem, '| react-native-video:', video)
sys.exit(1 if bad or not pem or video else 0)
PY
node "$ROOT/scripts/tmdb-key.ts" "$APP/main.jsbundle" || [ "${NO_TMDB:-}" = 1 ] || exit 1
/usr/libexec/PlistBuddy -c 'Print :MinimumOSVersion' "$APP/Info.plist" | sed 's/^/tvOS at least /'
if [ "$SDK" = appletvsimulator ]; then rm -rf "$TO" && cp -R "$APP" "$TO"; else
  rm -rf "$OUT/tvos-app" && mkdir -p "$OUT/tvos-app/Payload" && cp -R "$APP" "$OUT/tvos-app/Payload/"
  (cd "$OUT/tvos-app" && zip -qry new.ipa Payload) && mv "$OUT/tvos-app/new.ipa" "$TO"
fi
du -sh "$TO" | cut -f1
