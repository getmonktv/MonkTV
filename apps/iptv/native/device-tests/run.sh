#!/bin/zsh
# Test only. device-tests/run.sh build|pods|test [test...]|all : the silent mpv test app (ENTRY=entry.app-test.tsx
# DRIVER=app-driver.mjs: the real app) on the iPhone simulator, at low priority.
# Signed for this Mac only (no account): without a signature iOS gives no Keychain, where the app keeps the credentials.
# The simulator is always shut down at the end. Products stay out of /tmp, which a restart empties.
set -u
N=${0:a:h:h}; ROOT=${N:h:h:h}; OUT=$ROOT/.build; U=${SIM:-1ED870E0-1E14-4ED7-8D92-9BE92756280E}
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer LANG=en_US.UTF-8 CI=1 EXPO_NO_TELEMETRY=1 COCOAPODS_DISABLE_STATS=true METRO_MAX_WORKERS=2 ENTRY_FILE=${ENTRY:-entry.player-test.tsx} EXPO_PUBLIC_MONKTV_MUTED=1 REACT_NATIVE_NODE_MODULES_DIR=$N/node_modules
mkdir -p $OUT
low() { for i in {1..90}; do l=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ $l -lt $1 ] && return 0; sleep 10; done; echo "the load stayed at $l: stopped"; return 1; }
build() {
  low 8 || return 3
  cd $N/ios || return 1
  if [ "${1:-}" = pods ]; then taskpolicy -c utility nice -n 15 pod install > $OUT/pods.log 2>&1 || { tail -20 $OUT/pods.log | cut -c1-200; return 1; }; fi
  taskpolicy -c utility nice -n 15 xcodebuild -workspace MonkTV.xcworkspace -scheme MonkTV -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath $OUT/derived -jobs 3 ARCHS=arm64 ONLY_ACTIVE_ARCH=YES CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= COMPILER_INDEX_STORE_ENABLE=NO build > $OUT/xcode.log 2>&1
  local r=$?; echo "xcodebuild exit $r"
  grep -E "\*\* BUILD|error:|fatal error|Undefined symbol|duplicate symbol" $OUT/xcode.log | sed -E 's#/Users/[^ ]*/native/##' | cut -c1-240 | sort -u | head -15
  return $r
}
tests() {
  low 10 || return 3
  trap "xcrun simctl shutdown $U >/dev/null 2>&1" EXIT INT TERM
  xcrun simctl boot $U 2>/dev/null; nice -n 15 xcrun simctl bootstatus $U -b >/dev/null 2>&1
  xcrun simctl install $U $OUT/derived/Build/Products/Release-iphonesimulator/MonkTV.app || return 1
  low 20 || return 3
  echo "load at the start: $(sysctl -n vm.loadavg)"
  cd $N && nice -n 10 node device-tests/${DRIVER:-driver.mjs} "$@" > $OUT/tests.txt 2>&1 &
  local p=$!; sleep 2; xcrun simctl launch $U dev.tuo.iptv >/dev/null 2>&1 || echo "launch failed"
  wait $p; echo "driver exit $?"; xcrun simctl io $U screenshot $OUT/last.png >/dev/null 2>&1
  xcrun simctl terminate $U dev.tuo.iptv >/dev/null 2>&1
  cut -c1-330 $OUT/tests.txt; echo "load at the end: $(sysctl -n vm.loadavg)"
}
case ${1:-} in build) build ;; pods) build pods ;; test) shift; tests "$@" ;; all) build pods && tests ;; *) echo "build|pods|test|all"; exit 2 ;; esac
