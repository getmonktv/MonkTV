// Phones and tablets, when the direct player has no stream: YouTube's official IFrame Player API in an OS WebView
// (WKWebView, android.webkit.WebView), on a page of our own loaded with baseUrl https://<app id>: that is the Referer
// YouTube asks of embedding apps. The page shows only the picture: no controls, the player's frame larger than the
// box so that its title, channel, logo and buttons lie outside it (embedFrame), no touch reaching it, nothing it links
// to ever opened, ended before its end screen. Loaded only through the lazy import in index.ts, never in TV builds
// (react-native-webview's module is looked up when this file is evaluated, and they do not link it).
import * as Application from 'expo-application';
import { createElement, type Ref } from 'react';
import { WebView } from 'react-native-webview';
import { END_SCREEN_S, embedFrame } from '../trailer';

const ORIGIN = `https://${(Application.applicationId ?? 'tv.monk.app').toLowerCase()}`;

/** The page: one player, commands in through cmd(), events out as JSON messages. */
export function page(id: string, muted: boolean, language: string, width: number, height: number): string {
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
  const f = embedFrame(width, height);
  return `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body{margin:0;width:100%;height:100%;background:#000;overflow:hidden;pointer-events:none}
#f{position:absolute;left:${f.left}px;top:${f.top}px;width:${f.width}px;height:${f.height}px}#p{width:100%;height:100%}</style></head>
<body><div id="f"><div id="p"></div></div><script>
var p, cueing = false, ending;
function post(m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
function endEarly() {
  if (ending || !p.getDuration || p.getDuration() <= ${3 * END_SCREEN_S}) return;
  ending = setTimeout(function () { post({ t: 'ended' }); }, Math.max(0, p.getDuration() - ${END_SCREEN_S} - p.getCurrentTime()) * 1000);
}
function cmd(c, a) {
  if (c === 'stop') { clearTimeout(ending); if (p) p.stopVideo(); post({ t: 'stopped' }); return; }
  if (!p) return;
  if (c === 'play') p.playVideo();
  else if (c === 'next') { clearTimeout(ending); ending = undefined; cueing = true; p.cueVideoById(a); }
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
        if (e.data === 1) { endEarly(); post({ t: 'playing' }); }
        else if (e.data === 0) post({ t: 'ended' });
        else if (e.data === 5 && cueing) { cueing = false; post({ t: 'ready' }); }
      },
      onError: function (e) { post({ t: 'error', code: e.data }); }
    }
  });
}
</script><script src="https://www.youtube.com/iframe_api"></script></body></html>`;
}

export interface EmbedHandle {
  injectJavaScript(js: string): void;
}

/** The WebView: our page and YouTube's player frame load in it; anything else (its logo, a link) is refused. */
export function EmbedView(p: { html: string; web: Ref<EmbedHandle>; onMessage(data: string): void; onDied(): void }) {
  return createElement(WebView, {
    ref: p.web as Ref<WebView>,
    source: { html: p.html, baseUrl: ORIGIN },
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
    onMessage: (e) => p.onMessage(e.nativeEvent.data),
    onShouldStartLoadWithRequest: (r) =>
      !r.isTopFrame ||
      r.url === 'about:blank' ||
      r.url.indexOf(ORIGIN) === 0 ||
      r.url.indexOf('https://www.youtube-nocookie.com/embed/') === 0,
    onError: p.onDied,
    onContentProcessDidTerminate: p.onDied,
    onRenderProcessGone: p.onDied,
  });
}
