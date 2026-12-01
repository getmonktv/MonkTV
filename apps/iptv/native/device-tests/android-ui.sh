#!/bin/zsh
# Test only. device-tests/android-ui.sh <normal .apk> [avd]: touches the normal app on an Android emulator (tuo_phone), as ui.sh does on
# the iPhone one; on tuo_tv it uses the remote's keys after the set-up. The emulator has no sound, is always emulator-5580, and is always shut down. Its app data is cleared first.
set -u
N=${0:a:h:h}; ROOT=${N:h:h:h}; export OUT=$ROOT/.build ANDROID_HOME=$HOME/Library/Android/sdk
APK=${1:?the .apk}; AVD=${2:-tuo_phone}; A=($ANDROID_HOME/platform-tools/adb -s emulator-5580)
M=$ROOT/test-media
export FILMS=${FILMS:-$M/19_mkv_h264_ac3_10min.mkv,$M/40_mp4_index_at_the_end.mp4}
low() { for i in {1..60}; do [ $(sysctl -n vm.loadavg | awk '{print int($2)}') -lt $1 ] && return 0; sleep 10; done; echo "the load stayed high"; }
[ -f $APK ] || { echo "no such file: $APK"; exit 1; }
$A get-state >/dev/null 2>&1 && { echo "emulator-5580 is already running"; exit 1; }
low 10
mkdir -p $OUT/tap
node $N/device-tests/ui/server.mjs > $OUT/tap/android-server.log 2>&1 & S=$!
nice -n 15 $ANDROID_HOME/emulator/emulator -avd $AVD -port 5580 -no-window -no-audio -no-boot-anim -no-snapshot -cores 2 -memory 2048 -gpu host > $OUT/emulator.log 2>&1 &
trap "kill $S 2>/dev/null; $A emu kill >/dev/null 2>&1" EXIT INT TERM
for i in {1..90}; do [ "$($A shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
$A install -r $APK | tail -1; $A shell pm clear dev.tuo.iptv >/dev/null
$A reverse tcp:8096 tcp:8096 >/dev/null
low 10; echo "load at the start: $(sysctl -n vm.loadavg)"; $A logcat -c
$A shell am start -n dev.tuo.iptv/.MainActivity >/dev/null
[ $AVD = tuo_tv ] && export TV=1
caffeinate -i nice -n 10 node $N/device-tests/android-ui.mjs; R=$?
echo "crashes: $($A logcat -d | grep -c 'FATAL EXCEPTION')"; $A logcat -d | grep -E "FATAL EXCEPTION" -A4 | head -8 | cut -c1-160
exit $R
