# @monktv/source-jellyfin

Jellyfin library source plugin for `@monktv/source-core`: sign-in, paged films and series, details, direct-play resolver.
Kinds: `movie`, `series` (no live, no EPG, no catch-up). **Original files only**: nothing is ever transcoded or remuxed.

| Entry | Thread | What |
|---|---|---|
| `.` | worker | `jellyfinSource`: `probe`, `sync`, `detail` |
| `./descriptor` | any | `jellyfinDescriptor`: form, detection, names of the secret fields |
| `./resolver` | UI | `jellyfinResolver`: pure, no request per play (also the helpers the root entry shares) |

Tests run against `tests/jellyfin-mock`. It has **not been tried on a real server**.

## Facts and sources

Read at tag **v12.4** of `github.com/jellyfin/jellyfin` (the latest release on 2026-11-30). Tag v10.10.7 was only checked for the
points marked †. Parameters: the stable OpenAPI file of api.jellyfin.org, through Context7. Header format and parameter
name: `jellyfin/jellyfin-sdk-typescript`, also through Context7.

- **Sign-in**: `POST /Users/AuthenticateByName` with `{ Username, Pw }` (`UserController.cs`). An `AuthenticationException` is a
  401 and a `SecurityException` a 403 (`ExceptionMiddleware.cs`).
- **Header**: `Authorization: MediaBrowser Client="…", Device="…", DeviceId="…", Version="…", Token="…"`, values URI-encoded.
- **Token in a URL**: `ApiKey`† (`AuthorizationContext.cs`). `api_key` and the `X-Emby-*` headers need
  `EnableLegacyAuthorization` in v12.4, so they are never used.
- **User**: without `userId`, the library routes use the user of the token (`RequestHelpers.GetUserId`†).
- **One token per DeviceId and user**: a sign-in ends the older ones (`SessionManager.GetAuthorizationToken`).
- **Images**: `GET /Items/{id}/Images/…` has no `[Authorize]` (`ImageController.cs`), its base controller has none, and no
  `FallbackPolicy` is set. Image URLs therefore never have a token.
- **Stream**: OpenAPI describes `static` as "the original file will be streamed statically without any encoding". In
  `VideosController.GetVideoStream`, each `static=true` case sends the file, refuses with 400 or passes a remote file on,
  **except a DVD or Blu-ray folder (`VideoType`), which starts ffmpeg even with `static=true`**.
- **Versions**: the id of a media source is the id of that version's item (`BaseItem.GetVersionInfo`).
- **Why not `/Items/{id}/Download`**: it needs the separate download permission, logs a download and only serves the item's own
  file (`LibraryController.cs`).
- **CORS**: every origin, method and header is allowed by default (`CorsHosts = ["*"]`, `CorsPolicyProvider.cs`). An
  administrator or a reverse proxy can change that.

## Detection

| Input | Score |
|---|---|
| The Jellyfin form (`jellyfinUrl` + `jellyfinUser`; the password may be empty) | 90 |
| A web link: `…/web[/[index.html]]` with a `#/…` or `#!/…` route | 80 |

The sub-path is kept, `/web…` is removed, and an address without a scheme gets `http://`. The keys are not `url`, `user` and
`pass` because source-core reads those as an Xtream triplet. Never claimed: `.php`, `.m3u` and `.m3u8` paths, Xtream stream
URLs and `xtream://`, Stalker portals, Plex Web (port 32400, `#!/server`, `#!/media`, `#!/settings`). Emby uses the same kind of
web link, so an Emby link can be recognised as Jellyfin. A web link has no user name: its probe answers `auth-rejected` without a
request.

## Sign-in and secrets

- The probe makes one request: the sign-in, or `GET /Users/Me` for a configuration that already has a token.
- Saved: `base` and `deviceId` (public), `token` and `userId` (secret). **The user name and the password are not saved.**
- `deviceId` is `tuo-` plus 12 random characters. It is made at the first sign-in and kept with the source. It is not taken from
  the device or the person. It is per source, so adding the same account twice does not end the first sign-in. `Device` is the
  build target (`web`, `android`, …). Removing a source does not sign it out on the server.
- The header is used where `target.corsApplies` is false (requests) or `target.canSetForbiddenHeaders` is true (streams).
  Otherwise the token is in `ApiKey`, which a server or proxy may write to its access log.
- A 401 from sync or detail is an `HttpError` with `code: 'SIGN_IN_REQUIRED'`. The user has to sign in again.
- Quick Connect is not there: it needs a code on screen and repeated requests, and the contract has one form and one request.

## Sync

- `GET /UserViews`, then `GET /Items` for each library (view): `Recursive`, `IncludeItemTypes`, few `Fields`, 500 items per
  page (200 on `tv-low`), one request at a time. Categories are the libraries (rid = view id). A library without a type is
  mixed and is listed for both kinds. An item of two libraries is one row, in the first one. Genres are not categories.
- Each page goes to the sink, and the plugin waits for it, before the next request. Pause and abort work between requests and
  batches. Caps stop the requests and set `capped`, whose `seen` is a lower bound.
- `SortBy=DateCreated,SortName` ascending: new items come last. If the total changes between pages, the library is read
  once more and only new ids are added. If it changes again, or fewer items arrive than the total says, the report is
  `partial`. The server may have no final tie-break for items with the same date and name.
- **A failed request rejects the whole sync.** The app commits whatever a sync returns, so a partial list would remove
  titles. The old catalogue stays until a sync succeeds.
- Not listed: DVD and Blu-ray folders, virtual items and placeholders. ISO files are listed (the server sends them as
  they are), but players usually cannot play them.
- `ext` comes from `Container`. A comma list (`mov,mp4,m4a,…`, common for MP4) or an unknown name is `other`. A film's detail
  has the exact container of its own version. Episodes keep `other`, so the player gets no container hint for them.
- Only `OfficialRating` = `XXX` sets the adult flag.

**Several versions.** A row plays its own version (`mediaSourceId` = the item id). Other versions cannot be chosen. If that
version is a DVD or Blu-ray folder, the film is left out, even when another version could be played. Using the first
playable version would need `MediaSources`, with all its streams, or an extra request for those films.

## Details and playback

- A film takes one request. A series takes three or more: the item, `/Shows/{id}/Seasons` and pages of 200 from
  `/Shows/{id}/Episodes`. Season 0 is the specials. An episode without a season number also goes there, and one without an
  episode number gets 0. Missing episodes and DVD or Blu-ray folders are left out.
- The stream URL is `{base}/Videos/{id}/stream?static=true&mediaSourceId={id}`, plus `&ApiKey=…` where no header can be sent.
  A known container also gives `hints.filename` and `mimeType`. There is no `refresh`, and `alternate` is refused.
- Not there yet: subtitle files (a play makes no request, and rows have no place for them), and watched state and progress
  on the server.

## Platform limits

- An https page cannot use an http server (`mixed-content`).
- In a browser, the server must allow the app's origin (CORS), and the sign-in has a preflight.
- A redirect of the sign-in (http → https, for example) usually turns the POST into a GET: enter the final address.
- Direct play only: if the device cannot play the container or the codecs, the title does not play.

## Sizes

`size-limit` (minified + gzip, without `@monktv/source-core` and `@monktv/player-core`): `.` 4358 B, `./descriptor` 674 B,
`./resolver` 814 B.
