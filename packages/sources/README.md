# @monktv/sources

The user's sources behind one `Source` interface: Xtream panels, M3U playlists, Stalker portals, Jellyfin, Emby
and Plex servers, and Stremio add-ons. It recognizes what the user typed, keeps the credentials in the device's secrets, syncs lists and the
guide into storage, finds films and episodes, reads channels and the guide page by page, and builds a stream when
asked. It never opens a stream to probe, sync, find or check a source: `stream()` and `inUse()` run only inside
`playback.open`'s `resolve` ([@monktv/player](../player/README.md)). The app never branches on a source's kind and sees
a credential only through `sourceInput`; nothing here logs a link or a password.

The contract is [src/types.ts](src/types.ts). Mechanisms (sync, paged channels, the Play walk, memory):
[docs/architecture.md](../../docs/architecture.md#data-and-flows).

## API

From `@monktv/sources`:

- `addSource(input, signal, replaceId?, twins?)`: detects and probes the link (API or playlist endpoints only) and
  saves it: `{ entry }`, `{ needs }` for what the user must still type, or `{ twin }` (nothing saved) when one of
  `twins` is the same source behind another link (an add-on's manifest id, `entry.key`). With `replaceId` the source keeps
  its id, the user's guide link (unless the input has one) and their guide shift
- `sourceInput(entry)`: a saved source's link and sign-in, for its form (to see, copy or change); `whole`: a panel's one
  playlist link with both. Without the password for Jellyfin and Emby, whose token is kept instead
- `codeSignIn(signal)`: starts Plex's sign-in: the `code`, the `page` to type it on, the `url` that opens it with the code
  in, and `servers(signal)`, which waits for the user and gives the account's servers, each with the input for `addSource`
  (undefined: the code ran out)
- `openSource(entry)`: the `Source` of a saved entry (loads its kind's code lazily)
- `removeSource(id)`: stops its sync, wipes its secrets and stored data
- `offersOf(entry)`: what it gives (video, channels, subtitles, rows…), with no request
- `kindAvailable(kind)`: whether this build can add and use a kind (false where addSource refuses it as `'app-only'`:
  Stalker in the browser-based builds), with no request
- `findAll(sources, query, signal, onResult)`: searches every source in parallel; `onResult` once per source (8 s, then
  `'unreachable'`)
- `onChannelsChanged(fn)`: told when a sync replaced a source's channel pages
- `syncPlace(id?)`: where syncs run: `'worker'`, `'page'` (the worker failed in this run), undefined where the build
  installs no worker; with a source's id, under whose rules its next sync runs (`'page'` for a trial: its worker
  reached no server, so it tries again, then the page at once)
- `builtinAddons()`: the add-ons every device has (OpenSubtitles v3)
- `communityAddons(signal)`: the add-ons the Stremio community lists (name, link, description, types), once a session
- `setYouTube(streams)`: the player's `youtube` request, which lists and plays add-ons' YouTube videos (none: not listed)
- `setTorrServer(address)`: the user's TorrServer, through which add-ons' torrents play ('' hides torrent rows)
- `channelLabel(channel)`: a channel's name with the provider's prefix apart (`{ name, tag }`), for display
- `foldText(text)`: text as search compares it (no case, accents or punctuation)
- `releaseOf(name)`, `releaseFit(sub, video)`, `releaseWords(release)`: what a release name says of its timing (cut,
  group, lines, frame rate), how well a subtitle made for one fits a video (0: nothing says it does; the same group,
  then the same cut, a disc's or a service's, then lines and frame rate; another cut or frame rate never fits), and it
  in a few words ("BluRay · EXAMPLE", "WEB-DL · 1080p")
- `SourceError`: thrown with a `reason`: `auth`, `expired`, `unreachable`, `not-a-source`, `blocked-here`, `app-only`,
  `not-ready`

A `Source` has `entry`, `find`, `stream(key, signal, { catchup?, ts? })` (`ts`: the device plays MPEG-TS, so a
panel's live link is asked as MPEG-TS rather than HLS) and, by kind, `sync`, `channels`, `guide`, `has`, `lookup`, `inUse`,
`subtitles`, `catalogs`, `account`, the guide's link and shift, `update` and `configure`: an absent method means the
kind has no such thing. Types: `SourceEntry`, `SourceInput`, `Added`, `Offers`, `TitleQuery`, `Candidate`, `Channel`,
`ChannelList`, `Guide`, `Programme`, `GuideStatus`, `SyncProgress`, `InUse`, `Account`, `FindResult`, `MediaInfo`.

`find` gives a source's candidates best first: sure ones, then resolution (4K, 1440p, 1080p, 720p, SD, unknown),
release (REMUX, BluRay, WEB-DL, WEBRip, HDTV, unknown, CAM), size, then the provider's order; an aggregator add-on
(AIOStreams) keeps the order its server chose. Each `Candidate` carries `MediaInfo`, what is known without opening a
stream: `resolution` (lines), `release`, `videoCodec`, `hdr`, `audio` and `channels`, `languages`, `subtitles`,
`sizeBytes`, `bitrate` (kbit/s), `container`; `tags` are their chips in that fixed order (`src/core/media.ts`). It
comes from the name and the add-on's lines (all kinds), the container extension (Xtream), the link's extension (M3U,
add-ons), `get_vod_info` for the films found and the episode info of `get_series_info` (Xtream: API calls, at most 6
films, kept for the last titles), and the first media source's streams (Jellyfin, Emby, Plex). No link or credential is in them.

## Usage

Add a source, then sync it:

```ts
// Add a source from what the user typed. Probes API or playlist endpoints only: never a stream.
export async function add(signal: AbortSignal): Promise<SourceEntry | undefined> {
  const added = await addSource({ url: 'http://example.com:8080', user: 'user', pass: 'pass' }, signal);
  if (!('entry' in added)) return undefined; // ask the user for added.needs ('user', 'pass', 'mac', 'playlist'), add again
  return added.entry; // the app keeps the entries, in the user's order; the package keeps the rest
}

// Download its lists and guide. Call it only while nothing plays.
export async function sync(entry: SourceEntry, signal: AbortSignal): Promise<Source> {
  const source = await openSource(entry);
  await source.sync?.(signal, (p) =>
    console.log(p.list, p.saving ? 'storing' : 'downloading', Math.round(p.ratio * 100)),
  );
  return source;
}
```

Find a film, then play a candidate with one connection:

```ts
// Find a film in every source at once: one answer per source, in any order.
export async function find(sources: Source[], signal: AbortSignal): Promise<Map<Source, Candidate[]>> {
  const found = new Map<Source, Candidate[]>();
  await findAll(sources, { type: 'movie', tmdb: 603, titles: ['The Matrix'], year: 1999 }, signal, (source, r) => {
    // Best first; each says what it is without opening it: c.resolution, c.hdr, c.audio, c.container, c.sizeBytes…
    if ('candidates' in r) found.set(source, r.candidates);
    else console.log(source.entry.name, r.error.reason); // 'not-ready', 'unreachable', 'auth'…
  });
  return found;
}

// Play a candidate: the stream is built inside `resolve`, after the player closed the previous one.
export async function play(source: Source, candidate: Candidate): Promise<void> {
  const result = await playback.open(async (signal) => {
    const use = await source.inUse?.(signal);
    if (use && use.active >= use.max) throw new StreamError('refused', 'The account is in use elsewhere.');
    return source.stream(candidate.key, signal);
  });
  if (!result.ok && 'failure' in result) console.log(result.failure.reason);
}

// Which add-on subtitle fits the candidate that plays: 0 none, higher better; and what it was made for, in a few words.
export function subtitleFit(candidate: Candidate, subtitle: Subtitle): { fit: number; words: string } {
  const made = releaseOf(subtitle.release); // its release, as OpenSubtitles names it
  return { fit: releaseFit(made, releaseOf(candidate.label)), words: releaseWords(made) }; // 'BluRay · EXAMPLE'
}
```

A `Subtitle` of an add-on says what it was made for when the add-on does (OpenSubtitles v3): `release` (its file's
name, else the release it is filed under), `fps`, `sdh`. Its `id`, and OpenSubtitles' `m` and `g`, are not kept.

Channels and the guide, read from storage a page at a time:

```ts
// Read channels page by page: the list keeps its header in memory and a few pages of channels.
export async function firstChannels(source: Source, signal: AbortSignal): Promise<Channel[]> {
  const list = await source.channels?.(signal);
  if (!list) return []; // no list stored yet: sync first
  const out: Channel[] = [];
  for (let pos = 0; pos < Math.min(list.count, 50); pos++) {
    const channel = list.peek(pos) ?? (await list.read(pos));
    if (channel) out.push(channel);
  }
  return out;
}

// What is on now: the guide reads a channel's programmes from storage first.
export async function onNow(source: Source, channel: Channel, signal: AbortSignal): Promise<string | undefined> {
  const guide = await source.guide?.(signal);
  if (!guide) return undefined;
  await guide.load([channel.id]);
  return guide.nowNext(channel.id, Date.now() / 1000)?.[0]?.title;
}
```

All of them, with their imports: [examples/usage.ts](examples/usage.ts).

From `@monktv/sources/thread`, for the web and TV builds only (native never imports it): `setSyncWorker(start)` makes
every sync run in a fresh worker that `start` creates, and `serveSync(self)` is that worker's whole entry. The page
lends it its lane and refusals, records its names and drops its own memory at each step; a worker that fails here
moves syncs back to the page ([docs/architecture.md](../../docs/architecture.md#data-and-flows), Sync worker).

## Platforms

One entry for every build. What differs by device (storage, secrets, `fetch`, browser rules) comes from
[@monktv/platform](../platform/README.md), and what its player plays from the caller (`stream()`'s `ts`): it imports
only `@monktv/player/types`, never an engine (oxlint). A kind a device cannot reach fails with `SourceError('app-only')` or
`'blocked-here'` (Stalker needs headers a browser cannot send).

## Tests

```sh
pnpm vitest run packages/sources
pnpm --filter @monktv/sources typecheck
```

For tests only, `@monktv/sources/testing` gives `listOf(channels)`: a `ChannelList` held in memory.

Silent, offline, against `tests/iptv-mock`, `tests/stremio-mock`, `tests/jellyfin-mock` (Emby too) and
`tests/plex-mock`. Some tests stream the test
media: run `pnpm fixtures` once; in a worktree outside the main checkout set
`MONKTV_TEST_STREAMS=<main checkout>/test-streams`.
