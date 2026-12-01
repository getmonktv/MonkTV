#!/bin/zsh
# Test only. device-tests/ui.sh [-only-testing:Tap/TapTests/testA_Mkv ...]: touches the app built by
# `ENTRY=index.ts device-tests/run.sh build` (silent, no test entry) on the iPhone simulator. FRESH=1 removes it first.
# FILMS=<files, comma separated> (an MKV, an MP4 with its index at the end, a 4K film). The simulator is always shut down.
set -u
N=${0:a:h:h}; ROOT=${N:h:h:h}; OUT=$ROOT/.build; U=${SIM:-1ED870E0-1E14-4ED7-8D92-9BE92756280E}
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer LANG=en_US.UTF-8
M=$ROOT/test-media
export FILMS=${FILMS:-$M/19_mkv_h264_ac3_10min.mkv,$M/40_mp4_index_at_the_end.mp4,$M/36_mkv_h264_ac3_4k_50mbps.mkv}
APP=$OUT/derived/Build/Products/Release-iphonesimulator/MonkTV.app
grep -q "localhost:8097" $APP/main.jsbundle && { echo "this is the test entry: build with ENTRY=index.ts"; exit 1; }
for i in {1..60}; do [ $(sysctl -n vm.loadavg | awk '{print int($2)}') -lt 10 ] && break; sleep 10; done
mkdir -p $OUT/tap
GEM_HOME=$(echo /opt/homebrew/Cellar/cocoapods/*/libexec(N[1])) /opt/homebrew/opt/ruby/bin/ruby $N/device-tests/ui/make.rb $OUT/tap || exit 1
# LINK_FILE=<file with a real m3u link>: the app gets a made-up address, see real.mjs. Only testR*.
SERVER=server.mjs; [ -n "${LINK_FILE:-}" ] && SERVER=real.mjs
node $N/device-tests/ui/$SERVER > $OUT/tap/server.log 2>&1 & S=$!
# With a real account nothing of it stays in the simulator.
CLEAN=:; [ -n "${LINK_FILE:-}" ] && CLEAN="xcrun simctl uninstall $U dev.tuo.iptv && echo 'the app and its data were removed'"
trap "kill $S 2>/dev/null; $CLEAN; xcrun simctl shutdown $U >/dev/null 2>&1" EXIT INT TERM
xcrun simctl boot $U 2>/dev/null; nice -n 15 xcrun simctl bootstatus $U -b >/dev/null 2>&1
[ "${FRESH:-}" = 1 ] && xcrun simctl uninstall $U dev.tuo.iptv
xcrun simctl install $U $APP || exit 1
rm -rf $OUT/tap/result.xcresult
ioreg -r -k AppleClamshellState -d 4 | grep -q '"AppleClamshellState" = Yes' && { echo "the lid is closed: the Mac sleeps during the test"; exit 1; }
low() { for i in {1..60}; do [ $(sysctl -n vm.loadavg | awk '{print int($2)}') -lt 10 ] && return 0; sleep 10; done; echo "the load stayed high"; }
low # starting the simulator is heavy: the measures wait for it to settle
echo "load at the start: $(sysctl -n vm.loadavg)"
TEST_RUNNER_REAL=${LINK_FILE:+1} TEST_RUNNER_OUT=$OUT caffeinate -i taskpolicy -c utility nice -n 10 xcodebuild -project $OUT/tap/Tap.xcodeproj -scheme Tap -destination "id=$U" -derivedDataPath $OUT/tap/derived -resultBundlePath $OUT/tap/result.xcresult -parallel-testing-enabled NO -jobs 2 "$@" test > $OUT/tap/test.log 2>&1
R=$?; echo "touch tests exit $R, load $(sysctl -n vm.loadavg)"
grep -E "^TAP |error:|Test Case.*(passed|failed)|TEST (SUCC|FAIL)|BUILD FAILED" $OUT/tap/test.log | sed -E "s#$ROOT##g" | cut -c1-900
exit $R
