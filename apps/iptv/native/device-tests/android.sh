#!/bin/zsh
# Test only. device-tests/android.sh [build]: the real app (entry.app-test.tsx, muted) on the Android TV emulator, as app-driver.mjs tests
# the iPhone one. Low priority; only emulator-5580 is used, without sound, and it is always shut down.
set -u
N=${0:a:h:h}; ROOT=${N:h:h:h}; OUT=$ROOT/.build; export ANDROID_HOME=$HOME/Library/Android/sdk ANDROID=emulator-5580
export JAVA_HOME=/opt/homebrew/opt/openjdk@17 CI=1 NODE_ENV=production EXPO_NO_TELEMETRY=1 APP_TARGET=tv EXPO_TV=1 METRO_MAX_WORKERS=2 CMAKE_BUILD_PARALLEL_LEVEL=2
A=(adb -s $ANDROID); APK=$OUT/android-test.apk; mkdir -p $OUT
low() { for i in {1..90}; do l=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ $l -lt $1 ] && return 0; sleep 10; done; echo "the load stayed at $l: stopped"; return 1; }
if [ "${1:-}" = build ]; then
  low 8 || exit 3
  cd $N && nice -n 15 pnpm run prebuild:tv > $OUT/android-prebuild.log 2>&1 || { tail -12 $OUT/android-prebuild.log; exit 1; }
  cd android && rm -rf app/build/generated/assets app/build/intermediates/assets/release
  EXPO_PUBLIC_MONKTV_MUTED=1 ENTRY_FILE=entry.app-test.tsx taskpolicy -c utility nice -n 15 ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --max-workers=2 --no-daemon --console=plain > $OUT/gradle.log 2>&1
  r=$?; grep -E "^BUILD|^e: " $OUT/gradle.log; [ $r = 0 ] || { grep -A6 "What went wrong" $OUT/gradle.log; exit $r; }
  cp app/build/outputs/apk/release/app-release.apk $APK
fi
low 10 || exit 3
nice -n 15 $ANDROID_HOME/emulator/emulator -avd tuo_tv -port 5580 -no-window -no-audio -no-boot-anim -no-snapshot -cores 2 -memory 2048 -gpu host > $OUT/emulator.log 2>&1 &
trap "$A emu kill >/dev/null 2>&1" EXIT INT TERM
for i in {1..90}; do [ "$($A shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
$A install -r $APK | tail -1; $A shell pm clear dev.tuo.iptv >/dev/null
for p in 8096 8097; do $A reverse tcp:$p tcp:$p >/dev/null; done
low 20 || exit 3
echo "load at the start: $(sysctl -n vm.loadavg)"; $A logcat -c
cd $N && nice -n 10 node device-tests/app-driver.mjs > $OUT/android-tests.txt 2>&1 &
D=$!; sleep 2; $A shell am start -n dev.tuo.iptv/.MainActivity >/dev/null
wait $D; echo "driver exit $?"; cut -c1-330 $OUT/android-tests.txt
echo "crashes: $($A logcat -d | grep -c 'FATAL EXCEPTION')"; $A logcat -d | grep -E "FATAL EXCEPTION" -A4 | head -8 | cut -c1-160
