# Synthetic IPTV fixtures

Deterministic, synthetic Xtream / M3U / XMLTV / Stalker / TMDB / Cinemeta data for tests and the local mock
(`tests/iptv-mock/server.mjs`). Nothing here comes from a real provider: names are assembled from invented word
lists (`lib/words.mjs`), and only the *patterns and counts* follow the provider profile in `pkg-design/w3/R-data.md`.
The only credentials are the synthetic `u1` / `p@ss/1` (and `stbuser`/`stbpass`, MAC `00:1A:79:12:34:56` for Stalker).

```sh
node fixtures/iptv/gen.mjs --seed 1 --scale small|user|huge --out fixtures/iptv/out/<scale>   # out/ is gitignored
```

## API

```js
import { generate } from './fixtures/iptv/gen.mjs';
const fx = generate({ seed: 1, scale: 'user' /*, base: 'http://localhost:4100', anchor, adult, user, pass */ });
fx.files            // [{ path, type, chunks: () => Iterable<string>, gzip? }]: lazy writers, nothing rendered yet
await fx.write(dir) // streams every file to disk (+ manifest.json with counts and sha256)
fx.digest()         // sha256 over every non-gzip file; small/seed 1 is the committed golden (test/golden.json)
fx.catalog          // structure + row(i) builders (liveRow, vodRow(j, k), seriesRow, ids.*, tmdbOfWork, ...)
fx.playerApi(params, ctx) / fx.m3u(o) / fx.xmltv(o) / fx.stalker(q, headers, o) / fx.tmdb(path, q) / fx.cinemeta(path)
fx.counts()         // exact counts (rows, categories, separators, epg ids, m3u entries, xmltv programmes)
```

Only compact structure is precomputed (typed arrays: category of each row, separator flags, epg index, version
groups, multiplicities, episode prefix sums); every JSON row, M3U entry and programme is built on demand from
`mulberry32(mix(seed, salt, index))`. The huge scale is therefore always a stream: 10 MB of any huge list costs a
few MB of RSS (see the `[report]` line of the test).

## Scales

| | small | user | huge |
|---|---|---|---|
| live rows / categories / separators / null category | 300 / 12 / 6 / 3 | **9,086 / 90 / 161 / 24** | 300,000 / 600 / 2,000 / 300 |
| live with epg id (unique ids) / archive | 66 (40) / 6 | **2,019 (992) / 76** | 90,000 (**70,000 > 65,534**) / ~1,300 |
| VOD rows (unique streams) / categories | 1,200 (975) / 20 | **30,809 (24,985)** / 328 | 150,000 (121,000) / 800 |
| series / categories / episodes | 200 / 8 / ~4.3k | **7,463** / 36 / ~99k | 30,000 / 100 / ~225k |
| XMLTV channels / with programmes / programmes | 150 / 20 / ~1.8k | **4,448 / 435 / ~36.3k** (±24 h) | 72,000 / 1,150 / ~330k (7 days, ~90 MB) |
| get.php entries | all | ~133k (35 MB) | TV-stress shape: 9,086 live + 29,511 movies + all episodes ≈ 264k, 85 % episodes, ~68 MB |
| ids ≥ 2^31 | no | no | last 2,000 live and last 500 VOD streams |

User-scale generation to disk (115 MB, 66 files) takes about 1 s.

## What the data contains (DESIGN §7.1)

- **Xtream** (`player_api/`): bare `player_api.php` (`auth.json`, `auth-expired`, `auth-banned`, `auth-0`, outputs
  normal/empty/lying, `server_info.timezone: Europe/Rome`, `time_now` local string + `timestamp_now` epoch); the three
  category lists; bulk lists with one row per (stream, category) for VOD (copies differ only in `num`/`category_id`);
  string/number mixes (`tmdb`, `rating`, `rating_5based`, `tv_archive_duration`, `is_adult`, `category_id` string in live
  and number in VOD); `"0"`/`""`/`null` values and 24 null categories; flag-emoji category names; `XX:` / `IT|` prefixes,
  `[FEED]` tags, quality tokens, `+1` names, `(D)`/`(F)`, ALL CAPS, double/trailing spaces; separator channels; VOD
  `Title (YYYY) FHD|4K|SUB ITA|3D`, `[K]` karaoke; TMDB ids on ~85 % with version duplicates and ~1 % mis-tagged ids; junk
  extensions (`jpg` on VOD, `null]`/`p44`/`e76` on episodes); `get_vod_info` (incl. a no-tmdb "event" with an empty name),
  `get_series_info` (empty `seasons[]` on 2/3, ffprobe objects, an attached-pic PNG "video", the 2-episode series id 1
  and the 1,700-episode series id 2, varying episode title styles, TMDB search leftovers); base64 `get_short_epg` (4 rows,
  local strings + epochs, filler rows for channels without data); 7-day `get_simple_data_table`; an adult variant
  (`player_api/adult/`: `is_adult=1` rows, keyword categories).
- **M3U_plus** (`get.php/`): the same catalog; live mostly in the short `/U/P/ID` form and 1 in 5 as `/live/U/P/ID.ts`,
  `/movie/U/P/ID.ext`, `/series/U/P/EPISODE_ID.ext` with `Name S01 E01` titles; credentials path-encoded (`p%40ss%2F1`); an
  attribute zoo at the end (`tvg-shift`, `tvg-rec`, `timeshift=`, `tvg-chno`, `catchup`/`catchup-days`/`catchup-source`,
  `#EXTVLCOPT`, `#KODIPROP`, `url|User-Agent=`, plain non-Xtream http, udp and rtmp URLs); a BOM+CRLF variant with an
  `url-tvg` header.
- **XMLTV** (`xmltv/`): `+0100` offsets, exact duplicates, same-title overlaps (+1-3 min), different-title overlaps,
  `EPG non disponibile` fillers, entities (`&amp;`, `&#232;`, `&#34;`), CDATA descriptions; plain and gzip; DST-crossing weeks
  (`xmltv-dst-oct.xml` around 2026-10-25, `xmltv-dst-mar.xml` around 2027-03-28). Times come from the EU rule in
  `lib/time.mjs`, not from the host time zone.
- **Stalker** (`stalker/`): handshake, `get_profile` with status 0/1/2, 14-item pages, `ffmpeg ` prefixed cmds, XUI
  `play/live.php?mac=…&play_token=` cmds, `create_link`, both series shapes (VOD items with `series[]`, and `type=series`
  drill-down), the plain-text `Authorization failed.` body.
- **Inputs** (`inputs.json`): Xtream get.php forms (raw, encoded, `&amp;`, sub-path, triplet, `xtream://`, base64, stream
  URL), the Stalker get.php export (StreamVault conjunction), `/play/live.php`, a portal URL, a normal get.php with a stray
  `mac=`, plain M3U lists.
- **Metadata** (`meta/`): TMDB v3 movie/tv records with `append_to_response`, search, `find`; Cinemeta meta and search.
  TMDB knows works with `w % 10 != 9`, years are +1 for `w % 17 == 0`, Italian overviews are empty for `w % 6 == 0`;
  Cinemeta knows `w % 4 != 3`. API key: `tmdb-test-key`.
- **Edge corpora**: `corpus/m3u/` holds our own rewrite of the 16 R-libs (a) cases (BOM+CRLF, comma in attr, comma in
  name, raw quote in attr, missing tvg-*, `#EXTGRP`, `#EXTVLCOPT`, pipe headers, catchup, header `url-tvg`, rtmp/udp,
  attrs without spaces, single quotes, `#KODIPROP`, blank lines, `tvg-shift` 0) plus missing `#EXTM3U`/unquoted attrs,
  Xtream shapes with a duplicate / missing / relative URL, Unicode + a 6 kB line, and CR-only line ends. `corpus/xmltv/`
  holds small edge files (entities/CDATA, duplicates/overlaps, both DST transitions, mixed offsets, multi-lang + DOCTYPE +
  BOM, empty, truncated).

## Deviations / not yet

- XMLTV programme count at user scale is ~36.3k (spec ~35.7k, +1.7 %); exact-duplicate count is ~2.3k (R-data 3,490).
- The huge get.php has ~264k entries (~68 MB, 85 % episodes) instead of exactly 273k / 75 MB / 86 %.
- Live rows sharing an epg id are consecutive epg-carrying rows, not always variants of the same channel name.
- Huge has ~1,300 archive channels (archive rows are drawn from rows whose epg id has programmes).
