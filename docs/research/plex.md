# @monktv/source-plex

**Not built. Decision of 2026-11-30: stop.** The three entries are empty (`export {}`), and there is no mock and no test.
Don't register this package in an app.

There are two independent reasons:

1. **Terms.** They mention third-party clients, and Plex publicly invites them, but the terms don't clearly allow this app.
2. **Technical.** The public documentation leaves several things we need unconfirmed: CORS on user servers, range requests,
   how a decision is tied to a file request, and TMDB/IMDb ids in library lists.

This is a reading of public pages, not legal advice. Nobody signed in, created a PIN or contacted a Plex server.

## How it was checked

| Source | How it was read |
|---|---|
| [Terms][tos], revised 2025-10-30 | WebFetch got a 403, so it was read with Lightpanda, section by section |
| [Trademark guidelines][tm] | Lightpanda |
| [API reference][api] 1.2.3 | Saved as text with Lightpanda (about 410,000 characters). Read: headers, sign-in, paging, and the main parts of the media part, decision, image and section list entries. The rest was only searched by keyword, so "not found" means that the words were not found |
| [Remote playback rules][remote], modified 2026-04-10 | WebFetch got a 403, so it was read with Lightpanda |
| [API announcement][ann] (2025-09-15) and [Roku announcement][roku] (2025-11-19), both by PlexInfo | Lightpanda |
| [Developer home][dev], [smart TV announcement][tv], [2014-15 CORS thread][cors], [JWT thread][jwt] | WebFetch summaries only. Their wording was not checked in the original |
| [Secure connections][tls] | Lightpanda, first part only (cut at 12,000 bytes) |

Context7 only returned a third-party text that sends the user's password to `users/sign_in.json`. The official sign-in section
doesn't describe that method, so it was not used.

Not read: the Plex Pass feature list, the subscription terms and the privacy policy that the terms link to, and app store rules.

## a. Terms: not clearly allowed

For:

- The [announcement][ann] says the API documentation is for "Third-party clients that want to play content from a PMS".
- The [terms][tos] (section 1, "Interfacing Software") include "client applications that communicate directly or indirectly
  with the Plex Solution". They set duties for this software and don't ban it as a category.
- The [sign-in guide][auth] is written for other people's apps. It asks for an app name different from existing Plex products
  and a client identifier that the app generates. No app registration or app secret was found in it.

Against, all in section 1 of the [terms][tos]:

- The licence is "personal (non-commercial)", "revocable" and for "individual persons (and not entities)". No separate
  developer or commercial licence was found.
- Users may not "use the Plex Solution to create any service, software or documentation that performs substantially the same
  functionality as the Plex Solution". A media player with a library could fall under this. No text was found that says how
  this fits with the invitation above.
- Plex prohibits "replicating any exclusive Plex Pass functionality" and "obtaining Plex Pass functionality without a valid
  Plex Pass". The app's other features were **not compared** with that list.
- Making Interfacing Software available, or helping others to, gives Plex a worldwide, royalty-free licence to use, copy,
  promote and distribute it "(or its associated name)". Plex can also be authorised to let people who get a copy from Plex
  modify, sublicense and sell it. The author must have the rights to grant all this. There is an opt-out for Plex's own use,
  but Plex gets at least 30 days and need not confirm removal by others. **The owner would have to accept this**, and it must
  be checked against the licences of every dependency.
- The same clause requires a privacy notice and a copyright notice in the source code. Section 7 adds indemnification for
  your Interfacing Software.

Other conditions:

- **Review:** the [announcement][ann] says Plex is "not planning on vetting or giving official 'Stamps of Approval'".
- **Name and brand** ([guidelines][tm]): no "Plex" in the app name, though "for Plex" may follow a unique name. "Works with
  Plex" is allowed on the site. No Plex-like icons or look, and nothing that suggests endorsement. Using the marks requires
  an attribution. These are trademark rules and don't grant API rights.
- **Caching and stores:** no specific rule on caching API data and no store rule for other people's apps was found in the
  pages read. That is not permission.
- **The "Apache 2.0" line** in the [reference][api] appears as the licence of the OpenAPI document. Nothing read says that it
  licenses the service.

## b. Sign-in: documented, but not a text form

All from the [sign-in guide][auth], unless noted.

- **PIN with a token (called "legacy"):** `POST https://plex.tv/api/v2/pins`, then the user opens
  `https://app.plex.tv/auth#?…`, then the app reads `GET /api/v2/pins/{id}`. Web apps return through `forwardUrl`, and native
  apps poll about once per second. This needs no cryptography, secret or server of ours. The guide says 4-digit pins use
  `https://plex.tv/link`, which would suit a TV, but says so in the JWT section. A legacy PIN on that page is **unverified**.
- **JWT (recommended):** the app registers a key with the PIN and renews the token every 7 days. Registration is only shown
  with Ed25519. RS256 appears once, as an `alg` value for the JWT used at renewal. No RSA key registration is shown, so a
  full RS256 sign-in is **unverified**, and so is WebCrypto on the target TVs. Ed25519 in JavaScript would need a dependency.
- **JWT on user servers:** the guide says a JWT works on a Media Server. Users in the [JWT thread][jwt] say that their servers
  refuse it and suggest `/api/v2/devices` to get a legacy token. No staff reply was seen, so this is **unverified**. That call
  was not found in the reference and must not be used as a workaround.
- **End of legacy tokens:** they are still documented. No end date was found.
- **Browser access to plex.tv:** earlier anonymous preflights (2026-11-29, private notes) got
  `Access-Control-Allow-Origin: *` from `plex.tv/api/v2/resources` and `clients.plex.tv/api/v2/pins`. They were not repeated.
  They don't cover the other sign-in addresses or signed-in replies, and they are not a documented promise.
- **Our form:** `SettingField` has no PIN or polling step. The app would need to show a code or link, poll with a time limit
  and cancel, let the user choose a server and save the tokens as secrets. Asking people to paste a token is not the
  documented sign-in.

## c. Servers: discovery documented, access from our origin unverified

- **Discovery** ([guide][auth]): `GET https://clients.plex.tv/api/v2/resources?includeHttps=1&includeRelay=1&includeIPv6=1`
  returns the servers, an `accessToken` for each one and their connection URLs. Prefer `local`. Use `relay` "only … as a last
  resort", because its bandwidth is limited. Whether a relay can change the file is **unverified**. Under our rule, relays
  would be left out unless Plex confirms that they carry the original file.
- **CORS on user servers: unverified.** "CORS", "Access-Control" and "cross-origin" were not found in the reference. In the
  [2014-15 thread][cors], a user says that the server doesn't handle cross-domain access. The post is old and isn't marked as
  staff, so it proves nothing either way. CORS on plex.tv says nothing about user servers.
- **HTTPS:** the reference's server addresses use `https://….plex.direct:{port}`. The [support page][tls] says "Preferred"
  falls back to an insecure connection when no secure one is available. It also says the hosted Plex web app can't reach
  servers without secure connections, and that DNS rebinding protection can block local secure connections.
- **Mixed content:** browsers generally block these http requests from our https page, so it would need a working https
  address. Local network permissions in browsers, and the origin and CORS rules of packaged Tizen/webOS apps, are
  **unverified**.

## d. Playback: an original file is documented, but not the full flow

- **File:** [`GET /library/parts/{partId}/{changestamp}/{filename}`][part] returns "a media part for streaming or download",
  and the path comes from the part's `key`. `download=1` is for downloads, so it must not be used to avoid the playback rules.
- **Decision:** a server may make one itself for this request, but "Clients should not rely on ad-hoc decisions being made as
  this may be removed in the future". A proper client therefore calls
  [`GET /video/:/transcode/universal/decision`][decision] first. It has `directPlay`, `directStream`, `directStreamAudio`,
  `mediaIndex`, `partIndex` and `hasMDE`, and the `X-Plex-Client-Identifier` header is required. The text read doesn't say
  how the decision is tied to the file request, whether the call starts a session, or which values guarantee a direct-play
  or refused result. **Unverified.** It would also mean one request per play, so a pure resolver would not be enough.
- **Errors for the file:** 403 (download forbidden by the owner), 404, 503 (no decision was possible, or it was for a
  transcode) and 509 (not enough bandwidth). On 503 or 509 the app must stop. It must never call `start` or `fallback`.
- **Range requests: unverified.** The entry lists only 200 as a success. "206", "Partial Content", "Accept-Ranges" and
  "Content-Range" were not found in the reference. Seeking depends on this.
- **Token:** "all `X-Plex-` headers can also be sent as query string arguments" ([headers][headers]). A token in a media URL
  is therefore documented, but that URL is a secret. JSON needs `Accept: application/json`, because the default is XML.
- **Paid remote playback:** the [rules][remote] cover remote **video** when neither the server's admin has a Plex Pass nor
  the viewer has a Plex Pass or Remote Watch Pass. A connection that isn't detected as local counts as remote. The page has
  no exception for direct play, but doesn't name it either. Plex [announced][roku] the rule for "any third party clients
  using the API to offer remote streaming" in **2026**. Whether this has started, and the refusal a client would get, are
  **unverified**.
- **On a refusal:** stop, explain that a pass may be needed (if the server says so) and don't retry on another route. Never
  claim that a connection is local (for example with `location=lan`), use `download=1`, or switch to a relay or transcode to
  avoid the rule.

## e. Library: lists documented, ids in lists not confirmed

- **Lists:** `/library/sections/all`, then [`/library/sections/{id}/all`][list]. `/library/metadata/{ids}/allLeaves` returns
  the leaves of an item. The full season and episode flow was not checked.
- **Paging** ([guide][paging]): `X-Plex-Container-Start` and `X-Plex-Container-Size`, also as query parameters. The reply
  must be checked, because it may be unpaged or have a different size. `totalSize` is optional.
- **TMDB/IMDb ids:** `includeGuids` was not found. The `Guid` format (`imdb://tt…`, `tmdb://…`) is documented for replies
  from metadata providers, not in the list entry's parameters. Ids in paged lists are **unverified**. Using `includeGuids`
  anyway would mean relying on an undocumented parameter.
- **Images:** [`/library/metadata/{ids}/{element}/{timestamp}`][image] and `/photo/:/transcode` are both marked `user_token`.
  Plan for a token in image requests. It must be added only when needed and never saved in rows or ids. Whether an image
  loads without a token is **unverified**. `/photo/:/transcode` converts images, not video, but isn't needed.

## Verdict

"Not possible without workarounds" would claim more than was found. No technical ban or proof of failure was found, but the
documentation doesn't show that this can be built properly.

| Platform | Verdict |
|---|---|
| Web (https) | **Not approved.** Terms unclear. User-server CORS, range requests, the decision flow and list ids are unverified. An http-only server generally can't work from our https page |
| Tizen/webOS | **Not approved.** Same terms and API gaps. Packaged-app origin rules and TV sign-in are also unverified. The documented legacy flow needs no Ed25519 |
| Native | **Not approved.** Browser CORS and mixed-content rules don't apply, but the same terms and API gaps do |

The exception for a single point that needs a real server doesn't apply: several points are open, including the terms. A clear
error message would not settle the terms.

## What would change the decision

**All** of these are needed:

1. **A written answer from Plex** (<https://www.plex.tv/contact/?option=legal>) for this exact app: a modular player that
   also plays IPTV and other sources, on web, TV and native, with its real business model and stores. Ask:
   - whether it is allowed despite the "substantially the same functionality", non-commercial and Plex Pass clauses;
   - whether the Interfacing Software licence applies to the whole app or only the plugin, and whether it can be waived;
   - whether library data may be cached on the device, and which registration, name or store rules apply.

   The owner must then accept the conditions, with legal advice before any release. The pages on the "Not read" list above
   must be read too.
2. **Documentation or a written answer from Plex staff** ([developer forum][forum]) on:
   - CORS on user servers for any origin, including preflights, media, range requests and packaged TV apps;
   - range requests on media parts, and the exact decision steps for direct play only, with no transcode session;
   - whether a relay ever changes the file;
   - external ids in paged lists and images without a token in the URL, or approval of a token there;
   - the token type that user servers accept, how long legacy tokens will be supported, and RS256 key registration;
   - remote playback: enforcement for API clients, how it treats direct play, and the exact refusal.
3. **A test on a real server**, with the owner's consent and after points 1 and 2: web over https, real Tizen and webOS TVs
   and native. Cover local and remote connections, with and without a pass, plus seeking, refusals, and proof on the server
   that no transcode starts. A test shows what one version does. It can't replace points 1 and 2, or prove that other servers
   or versions do the same.

The app would also need a PIN sign-in step with a server picker, and a play step that can make the decision request.

## Recommendation

Remove this package folder until then, because its name and its `package.json` description promise a plugin that doesn't
exist. **Keep this file** by moving it to the project's design notes first.

[tos]: https://www.plex.tv/about/privacy-legal/plex-terms-of-service/
[tm]: https://www.plex.tv/about/privacy-legal/plex-trademarks-and-guidelines/
[dev]: https://developer.plex.tv/
[api]: https://developer.plex.tv/pms/
[auth]: https://developer.plex.tv/pms/#section/API-Info/Authenticating-with-Plex
[headers]: https://developer.plex.tv/pms/#section/API-Info/Headers
[paging]: https://developer.plex.tv/pms/#section/API-Info/Pagination
[part]: https://developer.plex.tv/pms/#tag/Library/operation/libraryGetPartsPartChangestampFilename
[decision]: https://developer.plex.tv/pms/#tag/Transcoder/operation/transcodeDecision
[list]: https://developer.plex.tv/pms/#tag/Content/operation/librarySectionGetAll
[image]: https://developer.plex.tv/pms/#tag/Library/operation/libraryMetadataGetElement
[remote]: https://support.plex.tv/articles/requirements-for-remote-playback-of-personal-media/
[tls]: https://support.plex.tv/articles/206225077-how-to-use-secure-server-connections/
[ann]: https://forums.plex.tv/t/public-api-docs-for-pms-are-here/930957
[roku]: https://forums.plex.tv/t/changes-coming-to-remote-streaming-on-roku/933671
[tv]: https://forums.plex.tv/t/changes-coming-to-remote-streaming-on-smart-tvs/937015
[cors]: https://forums.plex.tv/t/cross-origin-request-blocked-issue-unable-to-resolve/88304
[jwt]: https://forums.plex.tv/t/question-on-https-clients-plex-tv-api-v2-resources-and-jwt-authentication/934478
[forum]: https://forums.plex.tv/c/113
