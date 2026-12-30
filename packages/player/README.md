# @monktv/player

The only way to play. One `playback` per app owns the one-connection rule: before a stream opens, the one before is
closed and its close confirmed; the newest open wins; nothing is retried, probed or preloaded; a hidden app holds no
stream, and what it closed opens again where it was once the app shows; other tabs and windows share one slot. Engines
(the `<video>` element on the web, webOS and VIDAA, with hls.js and mpegts.js where it cannot play HLS or MPEG-TS; AVPlay
on Samsung; AVPlayer on iOS and Apple TV for MP4 files with mpv for the rest; mpv on desktop, Media3 on Android, W3C media
on Vega) sit behind one API. It never transcodes or remuxes on a server, and a stream it cannot play fails as
`'unsupported'` with the reason.

## What it is

Not a ready-made player screen. Two pieces:

- **`playback`**, a service: `open`, `close`, `pause`, `resume`, `seek`, tracks. It owns the stream and the one-connection
  rule; call it from anywhere.
- **`<VideoSurface>`**, one React component: where the picture appears. Mount it once at the app's root and never
  unmount it; move or hide it with its `style` (full screen, or a box for a preview).

The controls, the HUD, the channel list and the gestures are the app's ([@monktv/app](../app/README.md),
`src/screens/player`): this package draws only the picture.

```tsx
// The app's root: the one VideoSurface under everything, never unmounted. A screen moves it (full screen, or a box for
// a preview) by its style; the player draws whatever playback.open() opened into it.
export function Root(): ReactElement {
  const [state, setState] = useState(() => playback.state());
  useEffect(() => playback.subscribe(setState), []);
  return (
    <View style={{ flex: 1 }}>
      <VideoSurface style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} fit="contain" />
      {/* Your controls go over it: the package draws no buttons, only the picture. */}
      <Pressable
        onPress={() =>
          void playback.open(async () => ({ url: 'https://example.com/live.m3u8', format: 'hls', live: true }))
        }
      >
        <Text>{state.status === 'playing' ? 'Playing' : 'Play'}</Text>
      </Pressable>
      <Pressable onPress={() => (state.status === 'paused' ? playback.resume() : playback.pause())}>
        <Text>Pause / resume</Text>
      </Pressable>
      <Pressable onPress={() => void playback.close()}>
        <Text>Stop</Text>
      </Pressable>
    </View>
  );
}
```

The contract and every rule are in [src/types.ts](src/types.ts). Mechanisms and traps (redirects, live pause, trailers):
[docs/architecture.md](../../docs/architecture.md#one-connection).

## API

From `@monktv/player` (each build's entry, a `PlayerEntry`: [test/entries.ts](test/entries.ts) checks every one):

- `playback`: `open(resolve, reopen?, saved?)` (`reopen(at)`: how it opens again once the app shows after hiding closed
  it, or once back online after a live drop; else `resolve` runs again; `saved`: a file of `downloads`, which opens with
  no network), `close()`, `pause`, `resume`, `seek`, tracks,
  `adjust`, `pip`, `setNowPlaying` (what the system's own controls show and do: the lock screen and Control Center on
  Apple devices, a browser's media session and picture-in-picture window, media keys; the title, a second line, the
  artwork, and the app's "next" and "previous"), `state`, `subscribe`, `lend`,
  `state().size` (the playing picture's pixels as its decoder says them, absent until known: never probed),
  `volume` (a `Volume`, or undefined where none can be set: iOS browsers, Node): `kind` `'device'` on phones and
  tablets (the device's own media volume, its buttons' level; `watch` follows their changes, and while it does iOS
  draws no indicator of its own) or `'video'` elsewhere (the video's own, kept across opens); `get`, `set`, `watch`
- `VideoSurface`: the picture: mount exactly one at the app's root, never unmount it
- `support(format)`: `'yes'`, `'maybe'` or `'no'` for `'hls'`, `'ts'`, `'mp4'`, `'mkv'`, `'other'`: static, no request
- `controls`: what this engine can change while a stream plays (speed, delays, subtitle look), and whether it lists
  subtitle files. Where a build has two engines and the open stream's can do less (Apple: AVPlayer
  has no audio delay, mpv has), `state().controls` names that stream's; absent, the build's hold
- `Trailer`, `trailers`: a YouTube trailer's bare picture in a box; whether this device shows trailers
- `downloads`: files kept on the device, or undefined where it cannot keep them: `start(job)` (one at a time; the same
  id goes on from the byte reached), `stop()` (true once its connection is closed), `files()`, `remove(ids)`, `url(id)`
  of a whole one, `free()` bytes, `watch(handler)`, `left(files, name)`. A download is a stream to the provider: the app stops it before
  `playback.open`
- `licences`: the libraries this build's engine links into the app, each with its licence (Settings › Licences)
- `browser`, `underPage`: a page in a browser (what it cannot play, the apps can); the picture drawn under the page
  (desktop, Samsung)
- `pip`: picture in picture: `'system'` (the system's own small window: a browser's, its buttons from the Media
  Session; on iPhone, iPad and Android AVKit's or the activity's, which also floats by itself when the user leaves the
  app while a stream plays, with play/pause, skips over a title (AVKit's own interval over AVPlayer, else 10 s) and, on
  Android, the next episode of
  `setNowPlaying`), a `PipWindow` (desktop: the app's window turns small and stays on top; `move()` and `resize()` from
  the app's own controls) or `false` (TVs, Node). `playback.pip(on)` straight from the press; `state().pip` follows it.
  The floating picture keeps its stream; closing the window closes it, coming back from it keeps it

Also from the root, and from `@monktv/player/types` without engine code (what `@monktv/sources` and the app's logic
import): `Stream`, `Format`, `Subtitle`, `StreamError`, `PlayFailure`, `FailReason`, `OpenResult`, `PlaybackState`,
`Preferences`, `Adjustments`, `SubtitleStyle`, `Controls`, `Pip`, `PipWindow`, `PipRefusal`, `Volume`, `Episodes`, `TrailerProps`, `VideoSurfaceProps`, `mediaTrack`,
`LIVE_BUFFER_S`, `NO_ADJUSTMENTS`, `DEFAULT_SUBTITLE_STYLE`, and the languages (`src/language.ts`, CLDR's data in
`src/cldr.ts` and `src/names/`, written by `scripts/languages.ts`; the same on every engine, none has to have `Intl.DisplayNames`):
`languageTag` (one canonical tag for any way a language is written: `'ger'`, `'ces'`, `'pob'` → `'pt-BR'`,
`'zh-TW'` → `'zh-Hant'`, `'English'`; `''` for none), `languageKey` (its language alone: `'pt'`), `languageName`
(`'pob'`, `'it'` → "Portoghese (Brasile)"; an unnamed code in capitals) and `languageEndonym` ("Deutsch").
The names in an app language other than English come once `loadLanguageNames(lang)` read them.

A second subtitle line in another language, just above the first: `playback.selectText2(id)` (`state().text2Id`), only
where `controls.secondText` and `secondAllowed(controls, first, track)` (two of any tracks, or at most one of the
video's own); `setPreferences({ …, both: true })` shows the second language of `text` that way by itself.
MonkTV draws the lines itself over the picture, the same on every device (the second 80 % of the first's size, in one
block): the engines hand over their text (`Lines`, `lineLayout`, `pictureRect` in `subtitles.ts`); `playback.setSubtitleRoom(units)` keeps
them above the app's controls. A `SubtitleStyle`
`background` is `'shadow'`, `'box'` or `'none'`.

A `Track` (in `PlaybackState.audio` and `.text`) has its id, its own title (`label`, `''` when the file has none: the
app names the language) and `language`, plus what the engine knows: `forced`, `sdh`, `commentary`, `channels`,
`codec`. A subtitle file of
`Stream.subtitles` is listed after the video's own tracks with `from`, the `Subtitle.from` that names who gives it
(`''` when unknown), and its `sdh`, `release` and `matches`; the video's own tracks have no `from`. A `Subtitle` may say the `release` and `fps` it was made for, and the app marks the one that `matches` the
release that plays (listed first in its language). `Preferences.text` picks the first track of the first language
that has one, as listed (a forced one only when its language has no other). `Stream.codecs` (the catalog's names, never
fetched) lets iOS and Apple TV give a codec AVPlayer does not decode to mpv before anything opens.

## Usage

Open a stream, follow it, close it:

```ts
// Open a stream. The player closes the one before and waits for its close, then calls `resolve`: build the URL there.
export async function watch(): Promise<void> {
  if (support('hls') === 'no') return; // static: no request
  const result = await playback.open(async (signal) => {
    const res = await platform.fetch('https://example.com/api/link', { signal }); // e.g. a one-time link
    if (res.status === 404) throw new StreamError('not-found', 'Gone from the server.', 404);
    return { url: (await res.json()).url, format: 'hls', live: true };
  });
  if (result.ok) return; // the first media answer matched the format
  if ('superseded' in result) return; // a newer open or a close won
  console.log(result.failure.reason, result.failure.detail, browser ? result.failure.browser : undefined);
}

// Follow its state; change what the engine can change while it plays.
export function follow(): () => void {
  const off = playback.subscribe((s: PlaybackState) => console.log(s.status, s.position, s.audio.length));
  playback.setPreferences({ audio: ['it', 'en'], text: 'off' });
  if (controls.speed) playback.adjust({ speed: 1.5 });
  return off;
}

// Close it: resolves once the engine confirmed the close (the server may still count it a few seconds).
export const stop = (): Promise<void> => playback.close();
// Picture in picture where the build has it, straight from the user's press (a browser refuses it after an await).
// Phones and tablets also float by themselves when the user leaves the app while a stream plays; the window's next
// button (Android) plays what setNowPlaying says.
export function togglePip(next?: () => void): void {
  if (!pip) return;
  playback.setNowPlaying(next ? { next } : {});
  void playback
    .pip(!playback.state().pip)
    .then((on) => console.log(on === true ? 'floating' : on ? `refused: ${on.why}` : 'in the app'));
}
```

With its imports: [examples/usage.ts](examples/usage.ts). A source's stream comes from `Source.stream()` inside
`resolve`: see [@monktv/sources](../sources/README.md#usage).

## Platforms

Picked by export conditions in [package.json](package.json): `tizen` → `src/tizen/` (Samsung's AVPlay, its picture
under the page with the ink of `src/under.ts`, as desktop's; tested against a fake of AVPlay in
`test/avplay.test.ts`), `webos` → `src/web/index.ts` (no trailers), `web` and `vidaa` → `src/web/browser.ts` (plus YouTube trailers), `desktop` → `src/desktop/` (mpv in the Qt shell over
WebChannel), `vega` → `src/vega/`, `react-native` → `src/native/` (`.ios.ts` / `.android.ts` files by Metro; the native
modules in [native/](native): `mpv-player` on iOS and Apple TV (AVPlayer for MP4 files, libmpv for HLS and the rest, and
AVKit's picture in picture on iPhone and iPad),
`stream-connections` and `ffmpeg-audio` (Media3's FFmpeg audio decoders) on Android, `system-volume` and `picture-in-picture` (Android) on phones and tablets), `default`
→ `src/node.ts` (Node: every open fails as `'unsupported'`). All share `src/gate.ts`, which keeps the rules. The
react-native, vega and desktop entries also share `src/native/engine.ts` (one view per source, mounted only after the
one before confirmed its close): a change there reaches Vega and desktop too.

The web and TV entries build one `<video>` engine (`src/web/engine.ts`) with what the build adds, picked by the
package's `imports` key `#web-extra`: `webos` → `src/web/webos.ts` (no add-on: HLS and MPEG-TS go to LG's pipeline
behind `<video src>`), `vidaa` → `src/web/vidaa.ts` (MPEG-TS to the TV's own player where its `<video>` says it plays
`video/mp2t`, the rest as the web), else `src/web/mse.ts` (hls.js and mpegts.js through MSE, loaded on the first open of their
format). Which one plays a stream is chosen before opening, from static facts only: the device's `<video>` for a format
the build lists for the device's player, where no add-on takes it or its `canPlayType` confirms it; else the add-on;
else `<video>` where nothing else can (Safari's own HLS without MSE). It never switches while a stream plays.

## Tests

```sh
pnpm vitest run packages/player      # the gate's rules, engines' seams, subtitles, trailers (Node)
pnpm e2e:player                      # one stream in real Chromium and WebKit, against the IPTV mock
```

`e2e:player` streams the test media: run `pnpm fixtures` once; in a worktree outside the main checkout set
`MONKTV_TEST_STREAMS=<main checkout>/test-streams`. Native engines are tested only on devices and simulators.
