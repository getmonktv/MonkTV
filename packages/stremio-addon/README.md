# @monktv/stremio-addon

A small client of the [Stremio add-on protocol](https://github.com/Stremio/stremio-addon-sdk/blob/master/docs/protocol.md),
for add-ons that users install **themselves**, by URL. It knows, suggests and bundles none. On a title page it asks the
installed add-ons for versions of that film or episode, and keeps the **direct http(s) streams** only. It has no torrent
engine, proxy, debrid code or scraping, and it works around no browser limit. It has one entry, no dependencies (peers:
`@monktv/source-core`, `@monktv/player-core`), no DOM use and nothing at import time.

## Privacy (the app must do this)

- **Tell the user before the first use**, and keep their answer: "Each add-on that you install receives the id of the
  title (and the season and episode) and your IP address. Add-ons are run by other people: install only those you trust."
  Reading a manifest also shows the add-on your IP address. So does a logo or a poster, to the host that serves it.
- **Never ask for cards, lists or search results.** Ask only for the title page that is open. `title()` makes no request
  until `ask()`.
- **Recommended default: ask after a press** ("Look for versions"), with an automatic mode as an option. Opening a title
  page only to read about it then tells no one what the user is looking at. It also avoids a burst of requests to every
  add-on each time a page opens on a TV.
- Adult add-ons (`manifest.behaviorHints.adult`) are behind the parental rule with **everything** they give: their name,
  streams and catalogues. The protocol has no flag for one catalogue, so all the catalogues of an adult add-on are adult.
  Check the rule before `ask()`, when results are shown, and when a stream starts.

## The whole install URL is a secret

Its path and query can hold keys and tokens, so it goes in the secret store only. Elsewhere use `install.id` (a hash) and
`install.host`. The host is shown as it is: a few add-ons put a configuration in a subdomain, and that part is visible.
Pass `installSecrets(install)` to the log redaction: masking only the whole URL would miss the request URLs, which
replace its `/manifest.json`. Also secret: `configureUrl`, and the `url`, `headers` and subtitle URLs of a stream. Don't
save or log them. Errors are typed reasons without messages, so they never contain a URL.

The id is a 64-bit FNV hash, not a cryptographic one: a short configuration can be guessed from it, so keep it on the
device. A URL can also be made to have the id of another one, so when an id is already installed, compare the saved URL
and refuse a different one.

## Use

```ts
const parsed = parseInstallUrl('stremio://addon.example.org/my-configuration/manifest.json');
if (!parsed.ok) return show(parsed.reason);
const client = createAddonClient({ http: (id) => routerOf(id), pageProtocol: location.protocol });
const r = await client.manifest(parsed.install, signal);   // r.error.reason, or r.manifest

// Title page. Inside an effect: make it, and abort `signal` in the cleanup.
const title = client.title({ type: 'series', imdb: 'tt0000001', season: 1, episode: 2 }, installed, {
  signal, onChange: () => setResults(title.results()),     // a new array after each change
});
void title.ask();                                          // each add-on once; title.refresh(id?) asks again
streamVerdict(stream, target);                             // data only: no request
toPlayerSource(stream, target, { metadata: { title: 'Example' } });
```

`onChange` is a callback and not an async iterator: an effect only has to set its state, and one abort ends everything.

Give each add-on **its own HttpRouter** (`http: (id) => router`). Two add-ons of one host then share no queue and no
cooldown after a 401 or 403. Its fetch should pass `cache: 'no-store'` and `referrerPolicy: 'no-referrer'`. Without
`no-store` the browser's own cache can write answers to disk, and can answer a refresh itself.

## Behaviour

| | |
|---|---|
| Install URL | `http(s)://…/manifest.json`, and `stremio://` = `https://`. The scheme, host, default port and fragment are normalised; the path and query never change. URLs with a user name are refused, because fetch refuses them. No legacy or IPFS transport |
| Requests | simple GETs: `/{resource}/{type}/{id}[/{extra}].json` in place of the last `/manifest.json`, with the query kept. Parts are encoded with `encodeURIComponent`, the same set as stremio-core. Streams have no extra values: the docs define none and stremio-core sends none |
| Which add-ons | a short resource has the manifest's `types` and `idPrefixes`; an object has only its own. No or empty `idPrefixes`: every id. No `types`: nothing. Only the first resource of a name counts. Unreadable `idPrefixes` match nothing |
| Ids | `tt…` and `tt…:season:episode`. The docs define no TMDB ids: `tmdb:…` is sent only to an add-on whose stream `idPrefixes` name a `tmdb` prefix and that does not take the IMDb id |
| Configuration | `configurationRequired`: not usable, with the `configureUrl` (as stremio-web makes it). The app opens it only when the user asks |
| Limits | 10 s per answer (with the wait in the router's queue), 512 KiB per manifest, 1 MiB per answer, 300 streams per add-on, 100 subtitles per stream, 500 cards per page |
| Asking | all the add-ons at once, each with its own result. Each is asked at most once per `title()` object, also after a failure; only `refresh` asks again. Nothing changes after an abort, and an older answer never replaces a newer one |
| Memory | 40 answers, in memory only, failures never. `cacheMaxAge`, `staleRevalidate` and `staleError` in the answer, else `Cache-Control`; `no-store` and `no-cache` win. At most 10 minutes, or 1 minute when a link has a query or request headers (often temporary); stale time is included. Without a lifetime nothing is kept. `forget(install)` when an add-on is removed |
| Left out, and counted | `torrent` (and magnet), `youtube`, `external`, `usenet`, `archive`, `scheme` (ftp, rtmp…), `malformed`, `limit`. A stream whose headers are not valid is `malformed` |
| `'no'` | `mixed-content`, `headers-forbidden` (with their names), `country-blocked` (only when the app gives a country), `unsupported-scheme` |
| `'maybe'` | `not-web-ready`, `country-unknown`, `headers-needed` (headers a browser can set, but not for every player, and the server must allow them), `url-credentials` |
| `'unknown'` | all the rest: codecs are for the player's `canPlay`. No verdict ever makes a request |
| Player source | all the headers or none; `User-Agent` goes in `userAgent`. Subtitles need a known format (from the URL path: vtt, srt, ttml, ass, ssa), else they stay in `stream.subtitles` only. `proxyHeaders.response` is never applied: its content type is only a hint when no name has an extension. There is no `refresh` callback: only the user asks an add-on again |
| Catalogues | `catalogRequest(catalog, { skip, genre, search })` gives the extra values, or undefined when the catalogue cannot answer. `client.catalog()` gives plain cards and the `next` skip (pages of 100) |

A browser reports CORS errors and unreachable hosts in the same way, so `cors` means one or the other.

## In the app

`apps/iptv/app/src/addons` is the service (`index.ts` starts with the app, `runtime.ts` loads with the first use). The
screens are `screens/title/addons.tsx` and `screens/settings/Addons.tsx`. The app's rules are in docs/decisions.md, "Add-on".

## Sources

[stremio-addon-sdk](https://github.com/Stremio/stremio-addon-sdk) `docs/` (protocol, deep-links, advanced,
api/responses/{manifest,stream,subtitles,meta}, api/requests/define{Stream,Catalog}Handler) and `src/getRouter.js`;
[stremio-core](https://github.com/Stremio/stremio-core) d3e05c2 (`types/addon/manifest.rs`, `types/resource/stream.rs`,
`addon_transport/http_transport/http_transport.rs`, `constants.rs`); [stremio-web](https://github.com/Stremio/stremio-web)
a7e8823 (`ShellOpenHandler.ts`, `AddonDetailsModal.js`); the
[Fetch standard](https://fetch.spec.whatwg.org/#forbidden-request-header). No code was copied.

## Tests

`test/` runs against [`tests/stremio-mock`](../../tests/stremio-mock/README.md) through the real HttpRouter. After each
test of the client, the mock's `media` counter must be 0: no stream URL on the mock was contacted.
