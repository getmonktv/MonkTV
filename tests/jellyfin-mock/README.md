# Mock Jellyfin server

`server.mjs` is a Node-only mock (no dependencies) with deterministic synthetic data for `@monktv/source-jellyfin`.

```js
import { start, USER, PASSWORD } from './server.mjs';
const jf = await start({ base: '/jellyfin', movies: 1200, cors: true });
// jf.url, jf.stats, jf.requests, jf.transcodeUrls, jf.state, jf.options (can change while it runs), jf.revokeAll()
await jf.close();
```

From a shell: `node tests/jellyfin-mock/server.mjs 8097`; the counters are at `/__stats`.

Covered: sign-in (right, wrong and empty password; a new sign-in revokes the tokens of the same DeviceId), 401 for a
missing or revoked token, paging (also a server that limits or ignores it, or whose total changes), slow and failing
pages, containers (one name, a comma list, unknown, none), DVD and Blu-ray folders, virtual items, missing provider ids,
specials, images without a token, byte ranges, CORS on and off with preflights. `stats.legacyToken` counts `api_key` and
`X-Emby-*`; `stats.transcode` counts every URL that is not the plain static stream (it also lands in `transcodeUrls`).

`file` sets the media file of the streams. The repository has no small committed one, so by default a 64 KiB pattern is
sent, which is enough for requests and ranges but does not play.
