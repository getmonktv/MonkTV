// Phones and tablets: YouTube's official IFrame Player API in an OS WebView (WKWebView, android.webkit.WebView), on a
// page of our own loaded with baseUrl https://<app id>: that is the Referer YouTube asks of embedding apps. With a
// `direct` driver (direct.ts) the trailer plays in the device's player first, and here only when that fails. Loaded
// only through the lazy import in index.ts (react-native-webview's module is looked up when this file is evaluated,
// and the TV builds do not link it).
import { animation, platform } from '@monktv/platform';
import * as Application from 'expo-application';
import { createElement, type ReactElement, useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { type Driver, type DriverEvent, type MakeDriver, type Run, runTrailer } from '../trailer';
import type { TrailerProps } from '../types';
import type { DirectDriver } from './direct';
import { playback } from './index';

const ORIGIN = `https://${(Application.applicationId ?? 'tv.monk.app').toLowerCase()}`;
/** A page that died never answers 'stopped'. */
const STOP_ACK_MS = 1000;
const Box = animation.animatable(View);

/** The page: one player, commands in through cmd(), events out as JSON messages. */
function page(id: string, muted: boolean, language: string): string {
  const vars = {
    autoplay: 0,
    mute: muted ? 1 : 0,
    controls: 0,
    playsinline: 1,
    rel: 0,
    iv_load_policy: 3,
    fs: 0,
    disablekb: 1,
    cc_load_policy: 0,
    hl: language,
    enablejsapi: 1,
    origin: ORIGIN,
  };
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body,#p{margin:0;width:100%;height:100%;background:#000;overflow:hidden}</style></head>
<body><div id="p"></div><script>
var p, cueing = false;
function post(m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
function cmd(c, a) {
  if (c === 'stop') { if (p) p.stopVideo(); post({ t: 'stopped' }); return; }
  if (!p) return;
  if (c === 'play') p.playVideo();
  else if (c === 'next') { cueing = true; p.cueVideoById(a); }
  else if (c === 'mute') p.mute();
  else if (c === 'unmute') p.unMute();
}
function onYouTubeIframeAPIReady() {
  p = new YT.Player('p', {
    host: 'https://www.youtube-nocookie.com', videoId: ${JSON.stringify(id)}, width: '100%', height: '100%',
    playerVars: ${JSON.stringify(vars)},
    events: {
      onReady: function () { post({ t: 'ready' }); },
      onStateChange: function (e) {
        if (e.data === 1) post({ t: 'playing' });
        else if (e.data === 0) post({ t: 'ended' });
        else if (e.data === 5 && cueing) { cueing = false; post({ t: 'ready' }); }
      },
      onError: function (e) { post({ t: 'error', code: e.data }); }
    }
  });
}
</script><script src="https://www.youtube.com/iframe_api"></script></body></html>`;
}

/** `direct`: absent in store builds (index.ts). */
export default function Trailer(p: TrailerProps & { direct: DirectDriver | undefined }) {
  const [html, setHtml] = useState<string | null>(null);
  const [video, setVideo] = useState<ReactElement | null>(null);
  const [shown, setShown] = useState(false);
  /** Bumped when the WebView is asked to go: the effect after that commit confirms it is gone. */
  const [cleared, setCleared] = useState(0);
  const web = useRef<WebView>(null);
  const on = useRef<(e: DriverEvent) => void>(() => undefined);
  const live = useRef(false); // the page answered: it can confirm a stop
  const acks = useRef<Array<() => void>>([]);
  const gone = useRef<Array<() => void>>([]);
  const run = useRef<Run | undefined>(undefined);
  const props = useRef(p);
  props.current = p;
  const flush = (list: { current: Array<() => void> }) => {
    const all = list.current;
    list.current = [];
    all.forEach((f) => f());
  };

  useEffect(() => {
    let mounted = true;
    const cmd = (c: string, a?: string) =>
      web.current?.injectJavaScript(
        `cmd(${JSON.stringify(c)}${a === undefined ? '' : `, ${JSON.stringify(a)}`});true;`,
      );
    const unmount = () =>
      new Promise<void>((done) => {
        if (!mounted) return done(); // the component goes, and the WebView with it, in this commit
        gone.current.push(done);
        live.current = false;
        setShown(false);
        setHtml(null);
        setVideo(null);
        setCleared((n) => n + 1);
      });
    const reveal = () => setShown(true);
    const driver: Driver = {
      load: (id, muted) => setHtml(page(id, muted, p.language)),
      reveal,
      play: () => cmd('play'),
      next: (id) => cmd('next', id),
      mute: (m) => cmd(m ? 'mute' : 'unmute'),
      async destroy() {
        if (live.current)
          await new Promise<void>((ok) => {
            const t = setTimeout(ok, STOP_ACK_MS);
            acks.current.push(() => {
              clearTimeout(t);
              ok();
            });
            cmd('stop');
          });
        await unmount();
      },
    };
    const { direct } = p;
    const own: MakeDriver | undefined =
      direct &&
      ((cb) => {
        const d = direct(cb, setVideo);
        return {
          ...d,
          reveal,
          async destroy() {
            await d.destroy();
            await unmount();
          },
        };
      });
    const r = runTrailer(
      { ...p, onState: (s) => props.current.onState(s) },
      (cb) => {
        on.current = cb;
        return driver;
      },
      playback,
      platform,
      own,
    );
    run.current = r;
    return () => {
      mounted = false;
      r.stop();
      flush(acks);
      flush(gone);
    };
  }, []);
  useEffect(() => flush(gone), [cleared]);
  useEffect(() => run.current?.mute(p.muted), [p.muted]);

  const fade = animation.useTo({ opacity: shown ? 1 : 0 }, 200); // the kit makes it a cut where animations are off
  const message = (e: WebViewMessageEvent) => {
    let m: { t?: string; code?: number };
    try {
      m = JSON.parse(e.nativeEvent.data) as typeof m;
    } catch {
      return;
    }
    live.current = true;
    if (m.t === 'stopped') flush(acks);
    else if (m.t === 'ready' || m.t === 'playing' || m.t === 'ended') on.current({ type: m.t });
    else if (m.t === 'error') on.current({ type: 'error', code: Number(m.code) });
  };
  const died = () => on.current({ type: 'error', code: -1 });

  return createElement(
    Box,
    {
      // No colour of its own: once the WebView goes, the art under the box shows at once.
      style: [{ width: p.width, height: p.height }, fade as object],
      pointerEvents: shown ? 'auto' : 'none',
    },
    video,
    html &&
      createElement(WebView, {
        ref: web,
        source: { html, baseUrl: ORIGIN },
        style: { flex: 1, backgroundColor: '#000' },
        allowsInlineMediaPlayback: true,
        mediaPlaybackRequiresUserAction: false,
        allowsPictureInPictureMediaPlayback: false,
        allowsAirPlayForMediaPlayback: false,
        allowsFullscreenVideo: false,
        scrollEnabled: false,
        bounces: false,
        overScrollMode: 'never',
        setSupportMultipleWindows: false,
        webviewDebuggingEnabled: false,
        onMessage: message,
        // Our page and YouTube's player frame load here; anything YouTube opens at the top (its logo, a link) goes to
        // the YouTube app or the browser.
        onShouldStartLoadWithRequest: (r) => {
          if (!r.isTopFrame || r.url === 'about:blank' || r.url.indexOf(ORIGIN) === 0) return true;
          if (r.url.indexOf('https://www.youtube-nocookie.com/embed/') === 0) return true;
          Linking.openURL(r.url).catch(() => undefined);
          return false;
        },
        onError: died,
        onContentProcessDidTerminate: died,
        onRenderProcessGone: died,
      }),
  );
}
