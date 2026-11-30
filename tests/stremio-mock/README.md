# Mock Stremio add-ons

`server.mjs` (Node only, synthetic and deterministic): one server with many add-ons, each at `/<name>/manifest.json`.

```js
import { start } from './server.mjs';
const m = await start({ slowMs: 2000 });   // port 0: any free one
m.manifest('simple');                      // install URL; m.manifest('config', 'my-secret') is a configured one
m.count('simple');                         // stream requests of that add-on (or another resource: 'manifest', 'catalog')
m.stats();                                 // { requests, media, aborted, preflights }; also GET /__stats
m.state.down.add('stale');                 // that add-on now answers 500
m.reset(); await m.close();
```

`stats().media` counts the requests for `/media/*`. It must be 0 until the user presses Play.

| Add-ons | What they do |
|---|---|
| `simple`, `object`, `prefixes`, `tmdb` | short resources, an object resource (series only), another id prefix, `tmdb:` ids |
| `config` | `configurationRequired`, until its URL has a configuration |
| `adult`, `p2p` | the behaviour hints; `p2p` has torrents only |
| `invalid`, `huge`, `notjson`, `bigstreams`, `malformed` | answers that cannot be used, or only in part |
| `kinds`, `headers`, `subtitles` | every kind of stream (an http-only one too), `proxyHeaders`, sidecar subtitles |
| `cache`, `temporary`, `stale`, `header`, `nostore` | cache fields (with a temporary link in `temporary`) and `Cache-Control` headers |
| `slow`, `fail`, `denied`, `nocors`, `redirect`, `empty` | a late answer (`slowMs`), 500, 403, no CORS header, 307 to `simple`, no streams |
| `catalog` | pages of 100, a search, a required genre, a search-only catalogue |

The server is plain http: it is itself the http-only add-on for a page on https.
