# @monktv/source-stalker

Ministra/Stalker portal source plugin for `@monktv/source-core`. The client and the resolver are for **native builds only**: portals
need headers that browsers forbid (`Cookie`, `User-Agent`) and send no CORS headers. `./descriptor` is in every build, so web and
TV can recognise a portal and say that it needs the Android/iOS app.

| Entry | What |
|---|---|
| `.` | `stalkerSource`: probe, sync, series details, short EPG, account |
| `./descriptor` | `stalkerDescriptor`: form, detection, names of the secret fields, `validateMac` |
| `./resolver` | `stalkerResolver`: one `create_link` per attempt |

`.` and `./resolver` share one chunk on purpose: they use the same session, in memory. Protocol facts and their sources are in
`docs/research/stalker.md`. Everything here was tested against `tests/iptv-mock` and in-memory portals. **It has not been tried
on a real portal**, and the tests say nothing about compatibility with one.

## Identity and secrets

- Only what the user enters: portal, MAC, and optionally login, password, serial number, device ids and signature. Nothing is
  generated, derived, changed or tried in variants. `get_profile` sends `hd`, `auth_second_step` and the typed ids; it makes up no
  `stb_type`, hardware version, metrics or hash. A device conflict or a block is an error; nothing is tried again with other values.
- The MAC, login, password and the four ids are descriptor `secrets`. Tokens, cookies and links are only in memory. No error or
  log line has a URL, a header, portal text or an identity value. Errors are `StalkerError` with a `code`.
- `User-Agent` and `X-User-Agent` are the documented ones (R-stalker §1.2) and can be replaced per source in the form.
- **Redirects.** Every API request uses `redirect: 'manual'`. At most 2 same-origin hops are followed, through the router
  (none for `create_link`). Another host, port or scheme (http → https too) gets nothing: the result is `moved` /
  `STALKER_MOVED`, whose `origin` is `scheme://host[:port]`, for the user to enter.
- Cookies: the router always uses `credentials: 'omit'`. The portal's cookies stay with the session and cannot replace `mac`.

## Requests

- **Add** (`probeRequests: 9`): discovery takes at most 6: `server/load.php` before `portal.php` (R-stalker §1.1), and for a bare
  address last one `GET /` without identity, as a hint. Then `get_profile`; with a login, `do_auth` and `get_profile` again. The
  address that answers is saved as `endpoint`, and the first sync goes on with the same token. If an empty 200 needs `mac=` in the
  query, that is saved too (`macInQuery`).
- **A 401 or 403 begins the router's 5-minute cooldown, and discovery stops.** A portal that answers 403 at an earlier address
  has to be entered with its exact API address. A token that ends with a 401/403 is renewed only after the cooldown.
- **Session**: a token is used for `watchdog_timeout` (1-15 min, 5 min by default). Concurrent callers share one sign-in, which is
  always on the foreground lane (a play may need it while background work is paused). A dead token is renewed once per call and at
  most once a minute. A refused sign-in is not repeated for a minute.
- **Sync**: one request at a time on the background lane. Live uses `get_all_channels`, and pages only without a usable answer.
  Films and series have no such call: page 1 of every category, then page 2 of each, and so on. `PAGE_CAPS`: live 400, films 200, series
  200 pages per sync; at 14 rows a page that is at most about 2,800 films, so a large catalogue is **partial**, and reported as
  `partial` and `capped`. A page with nothing new ends its list. A failed request rejects the sync, and the old catalogue stays.
- **Browse**: a series takes at most 40 requests; a film none (no documented call). The short EPG is one `get_short_epg`.
- **Play**: the season list again for an episode, or the guide table of that day for catch-up, then exactly one `create_link`.
  Nothing else ever calls it. A failed one is not repeated: the controller's next attempt asks for a new link.
- The router gives the order: there is no queue in this package. One request at a time across lanes needs the account meter of
  the portal's host, and the sync side and the resolver must share one router.

## Commands and links

A row keeps its command without the MAC (`{mac}`) and without `play_token`, as `<command>#tuo:<solution>:<0|1>`. The solution
goes last so the store recognises credentials in the path and moves them to the secret store. `1` is a direct link (OwnTV's rule: a real host with a query or a
file name, and no temporary-link flag), played without `create_link`. A link may have a solution prefix and quotes. Only plain
http(s) is accepted, or a path on the portal's origin. Spaces, quotes, other schemes and loopback placeholders are refused. A
link that has an identity value plays only on the portal's origin (`STALKER_LINK_OTHER_ORIGIN`). The stream gets the `User-Agent`
and no portal header, because a player follows redirects. There is no `refresh` and no alternate format.

## Detection

| Input | Score |
|---|---|
| StreamVault conjunction (ValidateAndAddProvider.kt:555-570): path ends in `/get.php` and `username` non-blank and `type` is `m3u\|m3u_plus` and `password` starts with `live.php?` and `stream` + `extension` are present (top level or nested in the password's query) | 95 |
| Path ends in `/play/live.php` with a `stream` + `extension` route | 95 |
| The form (`portal` + `mac`, any http(s) address; `http://` is added), or a URL containing `/c/` or `stalker_portal` plus a MAC (field `mac`, or `mac=` in the URL) | 90 |
| A bare `mac=` on an otherwise normal get.php | null (the Xtream probe handles it) |

The MAC comes from the field, the top-level `mac=`, the nested password query, or (get.php export) the `username`; it is
upper-cased. `cfg.mac` is `null` when it does not match `MAC_RE` (the form's `validate` reports it), and no request is made then.

## Not supported

- A form POST for `do_auth` (only GET), Ministra API v3, and the `watchdog` ping while playing.
- A direct link that needs its `play_token`: the token is temporary, so it is not stored. Links that take the MAC to another
  origin (a separate stream server or port, for example).
- A portal that needs `stb_type` or other device values that the user cannot enter.
- Full film and series catalogues beyond the page caps, portal search, film details, bulk EPG (`get_epg_info`), and an archive
  list: catch-up needs a programme from another guide. Films filed as shows are found only when films and series are synced together.
- EPG rows without epoch times, and expiry dates that are not ISO dates or epoch numbers.

## Sizes

`size-limit` (minified + gzip, without `@monktv/source-core`): `.` 10,139 B and `./resolver` 6,786 B (report only; both include the
shared chunk), `./descriptor` 1,070 B. The descriptor is over its frozen 916 B and the 1 kB target because of the eight optional fields.
