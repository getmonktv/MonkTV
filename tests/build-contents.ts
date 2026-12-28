// Each build contains only its own target's code: `node tests/build-contents.ts [target…]`. Web/TV targets named (a
// packaging script checks the build it made): only those builds; none (pnpm check): every web/TV build, then the
// native and Vega bundles found on disk.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;

/** What a build's code is searched for: a label and its pattern. */
type Marker = readonly [label: string, re: RegExp];
type Target = 'tizen' | 'webos' | 'vidaa' | 'web' | 'desktop';

// Web and TV (apps/web): the built code is searched for each target's markers. A build carries only its own target's
// keys and device APIs.
const WEB_DIST = resolve(root, 'apps/web/dist');
const WAKE_LOCK: Marker = ['Wake Lock', /wakeLock/];
// YouTube's player for trailers: the builds served over http(s) (web, VIDAA). Tizen, webOS and the desktop run from
// file://, which YouTube refuses.
const YOUTUBE: Marker = ['YouTube driver', /iframe_api|youtube-nocookie/];
// A profile's photo from the system's file dialog: browsers and the desktop; TVs have none.
const FILE_PHOTO: Marker = ['photo file dialog', /accept=["`]image\/\*["`]/];
// Films kept on the device: the browser's private storage, a TV's downloader (`tizen.download`), the shell's files, the
// phones' and Android TV's module. webOS, VIDAA and Apple TV keep none (docs/platforms.md › Downloads).
const FILES_WEB: Marker = ['downloads in the browser', /createWritable/];
const FILES_TIZEN: Marker = ['downloads by tizen.download', /wgt-private\/downloads/];
const FILES_NATIVE: Marker[] = [['downloads module', /file not whole/]];
// Typing a form on a phone: Android TV (native/phone-input.ts) and VIDAA (vidaa.ts) carry its page
// (packages/platform/src/phone-page.ts); only Android TV its native module.
const PHONE_PAGE: Marker = ['phone input page', /var inputs=C\.fields/];
const PHONE_INPUT: Marker[] = [PHONE_PAGE, ['phone input module', /MonkPhoneInput/]];
const MARK: Record<Target, Marker[]> = {
  tizen: [
    ['tizen.tvinputdevice', /tvinputdevice/],
    ['Tizen webapis', /webapis/],
    ['Tizen Back key', /XF86Back|\b10009:/],
    // Samsung's own player: the build carries no browser engine (hls.js, mpegts.js).
    ['AVPlay', /application\/avplayer/],
    FILES_TIZEN,
  ],
  webos: [
    ['webOS relaunch', /webOSRelaunch/],
    ['webOS Back key', /GoBack|[{,]461:/],
  ],
  vidaa: [['VIDAA exit', /Hisense_Exit/], YOUTUBE, PHONE_PAGE],
  // Only the web build has voice search (TVs hide the microphone) and takes the player's touch gestures
  // (react-native-web's PanResponder: nothing else on the DOM uses it).
  web: [
    WAKE_LOCK,
    YOUTUBE,
    FILE_PHOTO,
    FILES_WEB,
    ['Web Speech API', /webkitSpeechRecognition/],
    ['player gestures', /onPanResponderGrant/],
  ],
  // The desktop app (apps/desktop): mpv in the Qt shell, reached over its web channel, and gamepads. It keeps the
  // screen on with Wake Lock as browsers do, and carries no browser engine (hls.js, mpegts.js).
  desktop: [['desktop shell player', /__monktvShell/], ['gamepad keys', /gamepadconnected/], FILE_PHOTO],
};
const WEB_ENGINES: Marker[] = [
  ['hls.js', /hlsjs|Hls\.isSupported|enableWorker/],
  ['mpegts.js', /mpegts/],
];
// The sync worker (apps/web/src/sync-worker.ts): in every web/TV build, its own file on the platform a worker can have,
// so no renderer and no player engine (core-js's own code names `document` and `createElement`: not searched).
const SYNC_WORKER = /^sync-worker-[\w-]+\.js$/;
const SYNC_PROTOCOL: Marker = ['sync worker protocol', /sources:sync/];
const WORKER_DENY: Marker[] = [
  ['React DOM', /createRoot|__reactContainer/],
  ['react-native-web', /react-native-web(?!view)/],
  ...WEB_ENGINES,
];
// Native-only modules (platform's Picture is expo-image on native, an <img> elsewhere; the launch screen is the
// system's; voice search is expo-speech-recognition; phones play trailers from an extracted stream, else in a WebView), the native animation kit (CSS runs the
// web and TVs), Liquid Glass and the system's tab bar (iOS).
const NATIVE_MARK: Marker[] = [
  ['expo-image', /ExpoImage/],
  ['expo-splash-screen', /ExpoSplashScreen/],
  ['expo-speech-recognition', /ExpoSpeechRecognition/],
];
// Trailers: every native build extracts the stream; only store builds (MONKTV_TRAILER_EMBED=1, never exported here)
// use YouTube's player in a WebView instead, so the exports carry no WebView.
const WEBVIEW: Marker[] = [['react-native-webview', /RNCWebView/]];
const EXTRACT: Marker[] = [['trailer extraction', /youtubei\/v1\/player/]];
const TRAILERS: Marker[] = [...WEBVIEW, ...EXTRACT];
// Android TV's launcher row (Watch Next): the TV bundle only.
const LAUNCHER: Marker[] = [['launcher Watch Next', /monktv:\/\/title\//]];
// The player's gestures set the brightness and the device's volume on phones and tablets; TV builds carry neither
// (platform's and player's native entries).
const GESTURES: Marker[] = [
  ['expo-brightness', /ExpoBrightness/],
  ['system-volume', /SystemVolume/],
];
// Haptics and the clipboard (platform.haptic, copy): phones and tablets only, as the gestures.
const HAPTICS: Marker[] = [
  ['expo-haptics', /ExpoHaptics/],
  ['expo-clipboard', /ExpoClipboard/],
];
// A profile's photo from the system's picker: phones, tablets and Android TV (tvOS has no photo library).
const PHOTO: Marker[] = [['expo-image-picker', /ExponentImagePicker/]];
// AVPlayer's view (player's video.ios.ts): iPhone, iPad and Apple TV only.
const AVPLAYER: Marker[] = [['AVPlayer view', /AvPlayerView/]];
const NATIVE_ONLY: Marker[] = [
  ...FILES_NATIVE,
  ...PHONE_INPUT,
  ...NATIVE_MARK,
  ...TRAILERS,
  ...LAUNCHER,
  ...GESTURES,
  ...HAPTICS,
  ...PHOTO,
  ...AVPLAYER,
  ['expo-video', /ExpoVideo/],
  ['Animated (native kit)', /createAnimatedComponent|useNativeDriver/],
  ['expo-glass-effect', /ExpoGlassEffect/],
  ['react-native-webview', /ReactNativeWebView/],
  ['react-native-screens', /RNSTabsHost|RNSModule/],
];
// Vega's player and remote (apps/vega): in no other build.
const VEGA: Marker[] = [
  ['react-native-w3cmedia', /KeplerVideoSurfaceView/],
  ['Vega remote names', /skip_forward/],
];
// Each web build: no other target's markers, native or Vega code. The desktop shares the browsers' Wake Lock; it and
// Tizen have no browser engine.
const TARGETS = Object.keys(MARK) as Target[];
const DENY = Object.fromEntries(
  TARGETS.map((t) => [
    t,
    [
      ...TARGETS.flatMap((k) => (k === t ? [] : MARK[k].filter((x) => !MARK[t].includes(x)))),
      ...NATIVE_ONLY.filter((x) => !MARK[t].includes(x)),
      ...VEGA,
    ],
  ]),
) as Record<Target, Marker[]>;
DENY.desktop = [...DENY.desktop.filter((m) => m !== WAKE_LOCK), ...WEB_ENGINES];
DENY.tizen = [...DENY.tizen, ...WEB_ENGINES];
// webOS plays every stream in LG's own media pipeline: no MSE engine (packages/player package.json `imports`).
DENY.webos = [...DENY.webos, ...WEB_ENGINES];
// Liquid Glass, the system's tab bar (react-native-screens' UITabBarController) and the trailer's AVPlayer (expo-video)
// are Apple's: in the iOS bundle, never on Android (react-native.config.ts links react-native-screens on iOS only,
// app.config.ts leaves expo-video out of Android: its trailers play in react-native-video).
const APPLE: Marker[] = [
  ['expo-video', /ExpoVideo/],
  ['expo-glass-effect', /ExpoGlassEffect/],
  ['react-native-screens tab bar', /RNSTabsHostIOS/],
  ['react-native-screens', /RNSTabsHost|RNSModule/],
];
const named = process.argv.slice(2);
const unknown = named.filter((t) => !TARGETS.includes(t as Target));
if (unknown.length) {
  console.error(`unknown target ${unknown.join(', ')}: one of ${TARGETS.join(', ')}`);
  process.exit(1);
}
for (const t of named.length ? (named as Target[]) : TARGETS) {
  const dir = resolve(WEB_DIST, t, 'assets');
  if (!existsSync(dir)) {
    console.error(`FAIL app ${t}: no build (run pnpm --filter @monktv/web build)`);
    failed++;
    continue;
  }
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  const errs: string[] = [];
  for (const f of files) {
    const code = readFileSync(resolve(dir, f), 'utf8');
    for (const [label, re] of DENY[t]) if (re.test(code)) errs.push(`${f}: ${label}`);
  }
  const worker = files.find((f) => SYNC_WORKER.test(f));
  const workerCode = worker ? readFileSync(resolve(dir, worker), 'utf8') : '';
  if (!SYNC_PROTOCOL[1].test(workerCode)) errs.push(`sync worker missing (${worker ?? 'no file'})`);
  for (const [label, re] of WORKER_DENY) if (re.test(workerCode)) errs.push(`${worker}: ${label}`);
  // Its own markers must be there, or the search proves nothing.
  const all = files.map((f) => readFileSync(resolve(dir, f), 'utf8')).join('\n');
  for (const [label, re] of MARK[t]) if (!re.test(all)) errs.push(`own marker missing: ${label}`);
  // Allo: every web build carries the same four static WOFF2 (packages/app/fonts/allo.css) and the licence beside them.
  const fonts = readdirSync(dir).filter((f) => /\.(woff2?|ttf|otf)$/.test(f));
  const allo = ['Regular', 'Medium', 'SemiBold', 'Bold'].map((w) => new RegExp(`^Allo-${w}-[\\w-]+\\.woff2$`));
  if (fonts.length !== 4 || !allo.every((re) => fonts.some((f) => re.test(f)))) errs.push(`fonts: ${fonts.join(' ')}`);
  if (!existsSync(resolve(dir, '../licenses/OFL.txt'))) errs.push('licenses/OFL.txt missing');
  if (errs.length) {
    failed++;
    console.error(`FAIL app ${t}:\n  ${errs.join('\n  ')}`);
  } else console.log(`ok   app ${t}: ${files.length} chunks, no other target's code; a sync worker without DOM`);
}
if (named.length) process.exit(failed ? 1 : 0);

// The native bundles (apps/native: pnpm native:export): no web engines, no DOM storage, no TV web APIs. Every one
// carries the trailer extraction and none the WebView (only store builds have it); Apple TV's trailers play in
// expo-video and it has no photo picker. Only phones and tablets carry the player's gestures and haptics. Only Android TV types forms on a phone
// and publishes to the launcher's Watch Next row.
const NATIVE_DIST = resolve(root, 'apps/native/dist');
const NATIVE_DENY: Marker[] = [
  ['hls.js', /hls\.js/],
  ['mpegts.js', /mpegts/],
  // Not react-native-webview (apps/native's package.json is in the bundle for its version).
  ['react-native-web', /react-native-web(?!view)/],
  ['indexedDB', /indexedDB/],
  ['localStorage', /localStorage/],
  SYNC_PROTOCOL,
  ...MARK.tizen,
  ...MARK.webos,
  // Phones' WebView page loads YouTube's player too; the phone page is Android TV's as well (PHONE_INPUT).
  ...MARK.vidaa.filter((m) => m !== YOUTUBE && m !== PHONE_PAGE),
  ...MARK.desktop,
  FILES_WEB,
  ...VEGA,
];
const BUNDLES: [name: string, dir: string][] = [
  ['android', '_expo/static/js/android'],
  ['ios', '_expo/static/js/ios'],
  ['tv', 'tv/_expo/static/js/android'],
  ['tvos', 'tv/_expo/static/js/ios'],
];
// Apple TV (dist/tv's iOS bundle): a TV build without what tvOS lacks or does not link (app.config.ts): voice search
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
      ...(tv
        ? [...PHONE_INPUT, ...LAUNCHER, ...EXTRACT, ...PHOTO, ...FILES_NATIVE]
        : tvos
          ? EXTRACT
          : [...EXTRACT, ...GESTURES, ...HAPTICS, ...PHOTO, ...FILES_NATIVE]),
      ...(name === 'ios' ? APPLE : tvos ? APPLE.filter(([l]) => l === 'expo-video') : []),
      ...(name === 'ios' || tvos ? AVPLAYER : []),
    ];
    const deny = [
      ...NATIVE_DENY,
      ...(name === 'ios' ? [] : tvos ? APPLE.filter(([l]) => l !== 'expo-video') : [...APPLE, ...AVPLAYER]),
      ...WEBVIEW,
      ...(tv || tvos ? [...GESTURES, ...HAPTICS] : []),
      ...(tv ? [] : [...PHONE_INPUT, ...LAUNCHER]),
      ...(tvos ? [...SPEECH, ...PHOTO, ...FILES_NATIVE] : []),
    ];
    const errs: string[] = [];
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

// The Vega bundle (apps/vega: pnpm vega:bundle, no SDK needed): Amazon's player and remote, none of the other
// builds' engines, Expo modules, WebView, trailers, speech, gestures or launcher row.
const VEGA_BUNDLE = resolve(root, 'apps/vega/dist/index.bundle');
if (existsSync(VEGA_BUNDLE)) {
  const code = readFileSync(VEGA_BUNDLE, 'utf8');
  const own = VEGA;
  const deny: Marker[] = [
    ...NATIVE_DENY.filter((m) => !VEGA.includes(m)),
    ...NATIVE_ONLY.filter(([label]) => label !== 'Animated (native kit)'),
    ['Expo modules', /ExpoModulesCore|requireNativeModule\(/],
    ['react-native-tvos', /TVEventControl/],
  ];
  const errs = [
    ...deny.filter(([, re]) => re.test(code)).map(([label]) => label),
    ...own.filter(([, re]) => !re.test(code)).map(([label]) => `own marker missing: ${label}`),
  ];
  if (errs.length) {
    failed++;
    console.error(`FAIL vega:\n  ${errs.join('\n  ')}`);
  } else console.log(`ok   vega: ${own.map(([label]) => label).join(', ')}; no other build's engines`);
} else console.log('skip vega: no bundle (pnpm vega:bundle)');

process.exit(failed ? 1 : 0);
