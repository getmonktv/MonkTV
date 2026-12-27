#!/usr/bin/env bash
# macOS app: scripts/app.sh <output dir> → <output dir>/MonkTV.app (this Mac's architecture and macOS or newer; ad-hoc
# signed, so it runs here; other Macs need a Developer ID signature and notarization; .github/workflows/mac.yml makes the
# release's, on an older macOS). Needs Homebrew: cmake ninja pkgconf mpv qtbase
# qtdeclarative qtwebengine qtwebchannel. Windows and Linux: .github/workflows/desktop.yml.
set -euo pipefail
D=$(cd "$(dirname "$0")/.." && pwd); ROOT=$(cd "$D/../.." && pwd)
mkdir -p "${1:?output dir}"; OUT=$(cd "$1" && pwd)
BREW=$(brew --prefix)
for f in cmake ninja pkgconf mpv qtbase qtdeclarative qtwebengine qtwebchannel; do
  [ -d "$BREW/opt/$f" ] || { echo "missing: brew install $f" >&2; exit 1; }
done
# The web app (its own export conditions: packages/*/src/desktop*), checked like every web build.
(cd "$ROOT/apps/web" && pnpm run build:desktop > /dev/null)
(cd "$ROOT" && node tests/build-contents.ts desktop && bash scripts/es-check.sh desktop) > /dev/null
# libmpv's pkg-config file names libarchive, which Homebrew keeps out of the default path.
export PKG_CONFIG_PATH="$BREW/opt/libarchive/lib/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
cmake -S "$D" -B "$D/build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH="$BREW" > /dev/null
ninja -C "$D/build" > /dev/null
APP=$OUT/MonkTV.app
rm -rf "$APP" && cp -R "$D/build/MonkTV.app" "$APP"
mkdir -p "$APP/Contents/Resources" && cp -R "$ROOT/apps/web/dist/desktop" "$APP/Contents/Resources/web"
# Qt (WebEngine's helper process included), libmpv, FFmpeg and their libraries go into the bundle.
"$BREW/opt/qtbase/bin/macdeployqt" "$APP" -qmldir="$D/src" > /dev/null 2>&1
# macdeployqt leaves WebEngine's helper app linked to Homebrew's Qt and looking for frameworks beside itself: it gets
# the app's Frameworks folder and links to the copies there.
H=$APP/Contents/Frameworks/QtWebEngineCore.framework/Versions/A/Helpers/QtWebEngineProcess.app/Contents
ln -sfn ../../../../../.. "$H/Frameworks"
for lib in $(otool -L "$H/MacOS/QtWebEngineProcess" | awk '/\/opt\/homebrew|\/usr\/local/ {print $1}'); do
  install_name_tool -change "$lib" "@executable_path/../Frameworks/${lib#*/lib/}" "$H/MacOS/QtWebEngineProcess" 2> /dev/null
done
install_name_tool -add_rpath @executable_path/../Frameworks "$H/MacOS/QtWebEngineProcess" 2> /dev/null || true
if otool -L "$APP/Contents/MacOS/MonkTV" "$H/MacOS/QtWebEngineProcess" "$APP"/Contents/Frameworks/*.dylib | grep -q "$BREW/"; then
  echo "the app still links to $BREW" >&2; exit 1
fi
# The oldest macOS it runs on: the newest any of its files asks for. macOS then says so, instead of the app crashing.
MIN=$(find "$APP" -type f \( -perm +111 -o -name '*.dylib' \) -exec vtool -show-build {} 2> /dev/null \; |
  awk '$1 == "minos" { print $2 }' | sort -V | tail -1)
[ -n "$MIN" ] || { echo "no minimum macOS found" >&2; exit 1; }
plutil -replace LSMinimumSystemVersion -string "$MIN" "$APP/Contents/Info.plist"
codesign --force --deep --sign - "$APP" > /dev/null 2>&1
echo "$(du -sh "$APP" | cut -f1 | tr -d ' '), macOS $MIN or later"
