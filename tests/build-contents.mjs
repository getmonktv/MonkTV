// Each build contains only its own target's code.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;

// Web and TV (apps/web): the built code is searched for each target's markers. A build carries only its own target's
// keys and device APIs.
const WEB_DIST = resolve(root, 'apps/web/dist');
const MARK = {
  tizen: [
    ['tizen.tvinputdevice', /tvinputdevice/],
    ['Tizen webapis', /webapis/],
    ['Tizen Back key', /XF86Back|\b10009:/],
  ],
  webos: [
    ['webOS relaunch', /webOSRelaunch/],
    ['webOS Back key', /GoBack|[{,]461:/],
  ],
  vidaa: [['VIDAA exit', /Hisense_Exit/]],
  // Only the web build plays YouTube trailers (TV apps run from file://, which YouTube refuses), has voice search (TVs
  // hide the microphone) and takes the player's touch gestures (react-native-web's PanResponder: nothing else on the
  // DOM uses it).
  web: [
    ['Wake Lock', /wakeLock/],
    ['YouTube driver', /iframe_api|youtube-nocookie/],
    ['Web Speech API', /webkitSpeechRecognition/],
    ['player gestures', /onPanResponderGrant/],
  ],
  // The desktop app (apps/desktop): mpv in the Qt shell, reached over its web channel, and gamepads. It keeps the
  // screen on with Wake Lock as browsers do, and carries no browser engine (hls.js, mpegts.js).
  desktop: [
    ['desktop shell player', /__monktvShell/],
    ['gamepad keys', /gamepadconnected/],
  ],
};
const WEB_ENGINES = [
  ['hls.js', /hlsjs|Hls\.isSupported|enableWorker/],
  ['mpegts.js', /mpegts/],
];
// Native-only modules (platform's Picture is expo-image on native, an <img> elsewhere; the launch screen is the
// system's; voice search is expo-speech-recognition; phones play trailers from an extracted stream, else in a WebView), the native animation kit (CSS runs the
// web and TVs), Liquid Glass and the system's tab bar (iOS).
const NATIVE_MARK = [
  ['expo-image', /ExpoImage/],
  ['expo-splash-screen', /ExpoSplashScreen/],
  ['expo-speech-recognition', /ExpoSpeechRecognition/],
];
const TRAILERS = [
  ['react-native-webview', /RNCWebView/],
  ['trailer extraction', /youtubei\/v1\/player/],
];
// Typing a form on a phone: Android TV builds only (packages/platform/src/phone-page.ts, native/phone-input.ts).
const PHONE_INPUT = [
  ['phone input page', /var inputs=C\.fields/],
  ['phone input module', /MonkPhoneInput/],
];
// Android TV's launcher row (Watch Next): the TV bundle only.
const LAUNCHER = [['launcher Watch Next', /monktv:\/\/title\//]];
// The player's gestures set the brightness on phones and tablets; TV builds carry neither (platform's native entry).
const GESTURES = [['expo-brightness', /ExpoBrightness/]];
const NATIVE_ONLY = [
  ...PHONE_INPUT,
  ...NATIVE_MARK,
  ...TRAILERS,
  ...LAUNCHER,
  ...GESTURES,
  ['expo-video', /ExpoVideo/],
  ['Animated (native kit)', /createAnimatedComponent|useNativeDriver/],
  ['expo-glass-effect', /ExpoGlassEffect/],
  ['react-native-webview', /ReactNativeWebView/],
  ['react-native-screens', /RNSTabsHost|RNSModule/],
];
const DENY = {
  web: [...MARK.tizen, ...MARK.webos, ...MARK.vidaa, ...MARK.desktop, ...NATIVE_ONLY],
  tizen: [...MARK.webos, ...MARK.vidaa, ...MARK.web, ...MARK.desktop, ...NATIVE_ONLY],
  webos: [...MARK.tizen, ...MARK.vidaa, ...MARK.web, ...MARK.desktop, ...NATIVE_ONLY],
  vidaa: [...MARK.tizen, ...MARK.webos, ...MARK.web, ...MARK.desktop, ...NATIVE_ONLY],
  desktop: [...MARK.tizen, ...MARK.webos, ...MARK.vidaa, ...MARK.web.slice(1), ...WEB_ENGINES, ...NATIVE_ONLY],
};
// Liquid Glass, the system's tab bar (react-native-screens' UITabBarController) and the trailer's AVPlayer (expo-video)
// are Apple's: in the iOS bundle, never on Android (react-native.config.js links react-native-screens on iOS only,
// app.config.js leaves expo-video out of Android: its trailers play in react-native-video).
const APPLE = [
  ['expo-video', /ExpoVideo/],
  ['expo-glass-effect', /ExpoGlassEffect/],
  ['react-native-screens tab bar', /RNSTabsHostIOS/],
  ['react-native-screens', /RNSTabsHost|RNSModule/],
];
for (const t of ['web', 'tizen', 'webos', 'vidaa', 'desktop']) {
  const dir = resolve(WEB_DIST, t, 'assets');
  if (!existsSync(dir)) {
    console.error(`FAIL app ${t}: no build (run pnpm --filter @monktv/web build)`);
    failed++;
    continue;
  }
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  const errs = [];
  for (const f of files) {
    const code = readFileSync(resolve(dir, f), 'utf8');
    for (const [label, re] of DENY[t]) if (re.test(code)) errs.push(`${f}: ${label}`);
  }
  // Its own markers must be there, or the search proves nothing.
  const all = files.map((f) => readFileSync(resolve(dir, f), 'utf8')).join('\n');
  for (const [label, re] of MARK[t]) if (!re.test(all)) errs.push(`own marker missing: ${label}`);
  if (errs.length) {
    failed++;
    console.error(`FAIL app ${t}:\n  ${errs.join('\n  ')}`);
  } else console.log(`ok   app ${t}: ${files.length} chunks, no other target's code`);
}

// The native bundles (apps/native: pnpm native:export): no web engines, no DOM storage, no TV web APIs. Phones and
// tablets carry trailers; the TV builds (dist/tv: Android TV and Apple TV) none, since they link neither the WebView nor
// a trailer player (Android TV's installs on phones too). Only Android TV types forms on a phone and publishes to the
// launcher's Watch Next row.
const NATIVE_DIST = resolve(root, 'apps/native/dist');
const NATIVE_DENY = [
  ['hls.js', /hls\.js/],
  ['mpegts.js', /mpegts/],
  // Not react-native-webview (apps/native's package.json is in the bundle for its version).
  ['react-native-web', /react-native-web(?!view)/],
  ['indexedDB', /indexedDB/],
  ['localStorage', /localStorage/],
  ...MARK.tizen,
  ...MARK.webos,
  ...MARK.vidaa,
  ...MARK.desktop,
];
const BUNDLES = [
  ['android', '_expo/static/js/android'],
  ['ios', '_expo/static/js/ios'],
  ['tv', 'tv/_expo/static/js/android'],
  ['tvos', 'tv/_expo/static/js/ios'],
];
// Apple TV (dist/tv's iOS bundle): a TV build without what tvOS lacks or does not link (app.config.js): voice search
// (no Speech framework), Android TV's phone input and launcher row, and Apple's phone-only parts.
const SPEECH = NATIVE_MARK.filter(([label]) => label === 'expo-speech-recognition');
if (existsSync(resolve(NATIVE_DIST, '_expo'))) {
  for (const [name, dir] of BUNDLES) {
    const at = resolve(NATIVE_DIST, dir);
    if (!existsSync(at)) {
      failed++;
      console.error(`FAIL native ${name}: no export (pnpm native:export)`);
      continue;
    }
    const tv = name === 'tv';
    const tvos = name === 'tvos';
    const own = [
      ...(tvos ? NATIVE_MARK.filter((m) => !SPEECH.includes(m)) : NATIVE_MARK),
      ...(tv ? [...PHONE_INPUT, ...LAUNCHER] : tvos ? [] : [...TRAILERS, ...GESTURES]),
      ...(name === 'ios' ? APPLE : []),
    ];
    const deny = [
      ...NATIVE_DENY,
      ...(name === 'ios' ? [] : APPLE),
      ...(tv || tvos ? [...TRAILERS, ...GESTURES] : []),
      ...(tv ? [] : [...PHONE_INPUT, ...LAUNCHER]),
      ...(tvos ? SPEECH : []),
    ];
    const errs = [];
    let all = '';
    for (const f of readdirSync(at).filter((x) => x.endsWith('.hbc') || x.endsWith('.js'))) {
      const code = readFileSync(resolve(at, f)).toString('latin1');
      all += code;
      for (const [label, re] of deny) if (re.test(code)) errs.push(`${f}: ${label}`);
    }
    for (const [label, re] of own) if (!re.test(all)) errs.push(`own marker missing: ${label}`);
    if (errs.length) {
      failed++;
      console.error(`FAIL native ${name}:\n  ${errs.join('\n  ')}`);
    } else console.log(`ok   native ${name}: ${own.map(([label]) => label).join(', ')}; no web engines or DOM storage`);
  }
} else console.log('skip native: no export (pnpm native:export)');

process.exit(failed ? 1 : 0);
