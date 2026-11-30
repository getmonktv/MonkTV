#!/bin/zsh
# An unsigned IPA of the iPhone app (to be signed before it is installed): scripts/ipa.sh <output.ipa>. Low priority.
set -eu
N=${0:a:h:h}; ROOT=${N:h:h:h:h:h:h}; OUT=$ROOT/ios-build; TO=${1:?output .ipa}
for v in ${(k)parameters[(I)EXPO_PUBLIC_TUO_*]}; do unset $v; done # no test switch
unset ENTRY_FILE APP_TARGET EXPO_TV 2>/dev/null || true
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer LANG=en_US.UTF-8 CI=1 NODE_ENV=production EXPO_NO_TELEMETRY=1 COCOAPODS_DISABLE_STATS=true METRO_MAX_WORKERS=2 REACT_NATIVE_NODE_MODULES_DIR=$N/node_modules
mkdir -p $OUT
cd $N && nice -n 15 pnpm run prebuild:ios > $OUT/ipa-prebuild.log 2>&1 || { tail -15 $OUT/ipa-prebuild.log; exit 1; }
cd ios && taskpolicy -c utility nice -n 15 pod install > $OUT/ipa-pods.log 2>&1 || { tail -15 $OUT/ipa-pods.log | cut -c1-200; exit 1; }
rm -rf $OUT/ipa-app && mkdir -p $OUT/ipa-app
taskpolicy -c utility nice -n 15 xcodebuild -workspace Tuo.xcworkspace -scheme Tuo -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath $OUT/derived -jobs 3 CODE_SIGNING_ALLOWED=NO COMPILER_INDEX_STORE_ENABLE=NO build > $OUT/ipa-xcode.log 2>&1 \
  || { grep -E "error:|Undefined symbol|duplicate symbol" $OUT/ipa-xcode.log | cut -c1-220 | sort -u | head; exit 1; }
APP=$OUT/derived/Build/Products/Release-iphoneos/Tuo.app
echo "built: $(du -sh $APP | cut -f1), $(lipo -archs $APP/Tuo)"
# Nothing of the test tools may be in it.
python3 -I - $APP <<'PY'
import os, sys
bad = [b'localhost:8097', b'spike', b'EXPO_PUBLIC_TUO']
js = open(os.path.join(sys.argv[1], 'main.jsbundle'), 'rb').read()
found = [b.decode() for b in bad if b in js]
pem = [os.path.join(d, f) for d, _, fs in os.walk(sys.argv[1]) for f in fs if f == 'cacert.pem']
print('test code in the bundle:', found or 'none', '| root certificates:', len(pem), '| react-native-video:', any('RCTVideo' in d for d, _, _ in os.walk(sys.argv[1])))
sys.exit(1 if b'localhost:8097' in js or not pem else 0)
PY
mkdir $OUT/ipa-app/Payload && cp -R $APP $OUT/ipa-app/Payload/
cd $OUT/ipa-app && rm -f new.ipa && zip -qry new.ipa Payload && mv new.ipa $TO
ls -lh $TO | awk '{print $5}'; /usr/libexec/PlistBuddy -c 'Print :MinimumOSVersion' $APP/Info.plist | sed 's/^/iOS at least /'
