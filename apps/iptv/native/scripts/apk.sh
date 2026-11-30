#!/bin/zsh
# The normal Android APK (phones, Android TV, Fire TV; both ABIs; sound on; debug signature, for tests): scripts/apk.sh <output.apk>
set -eu
N=${0:a:h:h}; W=${N:h:h:h}; ROOT=${N:h:h:h:h:h:h}; OUT=$ROOT/ios-build; TO=${1:?output .apk}
for v in ${(k)parameters[(I)EXPO_PUBLIC_TUO_*]}; do unset $v; done # no test switch
unset ENTRY_FILE 2>/dev/null || true
export JAVA_HOME=/opt/homebrew/opt/openjdk@17 ANDROID_HOME=$HOME/Library/Android/sdk CI=1 NODE_ENV=production EXPO_NO_TELEMETRY=1 APP_TARGET=tv EXPO_TV=1 METRO_MAX_WORKERS=2 CMAKE_BUILD_PARALLEL_LEVEL=2
mkdir -p $OUT
cd $W && nice -n 15 pnpm build > $OUT/apk-packages.log 2>&1 || { tail -15 $OUT/apk-packages.log; exit 1; }
cd $N && nice -n 15 pnpm run prebuild:tv > $OUT/apk-prebuild.log 2>&1 || { tail -15 $OUT/apk-prebuild.log; exit 1; }
cd android && rm -rf app/build/generated/assets app/build/intermediates/assets/release
taskpolicy -c utility nice -n 15 ./gradlew :app:assembleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a --max-workers=2 --no-daemon --console=plain > $OUT/apk-gradle.log 2>&1 \
  || { grep -E "^e: |What went wrong" -A5 $OUT/apk-gradle.log | head -20; exit 1; }
APK=app/build/outputs/apk/release/app-release.apk
python3 -I - $APK <<'PY'
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1]); js = z.read('assets/index.android.bundle')
test = [b.decode() for b in (b'localhost:8097', b'localhost:8098') if b in js]
print('ABIs:', sorted({n.split('/')[1] for n in z.namelist() if n.startswith('lib/')}), '| test code:', test or 'none', '| mpv:', any('libmpv' in n or 'cacert' in n for n in z.namelist()))
sys.exit(1 if test else 0)
PY
cp $APK $TO; ls -lh $TO | awk '{print $5}'
