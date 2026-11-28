# @tuo/source-stalker

Ministra/Stalker portal source plugin for `@tuo/source-core`. Phase 1 ships only `./descriptor` (detection and form), so web and
TV builds can recognise a Stalker input and explain that it needs the Android/iOS app.

Status: **`./descriptor` implemented** (w2-source-xtream). The portal client (handshake, get_profile, create_link, paging, EPG) is
**phase 2** and RN-native only: it needs forbidden headers (Cookie, User-Agent), DESIGN §1.1, §1.4.

## Entry points

- `@tuo/source-stalker/descriptor`: `stalkerDescriptor` (id `stalker`, priority 40), `StalkerCfg { portal, mac | null }`,
  `MAC_RE`, `validateMac(v)`.

## Descriptor

- Capabilities: kinds all, detail movie + series, EPG `short-epg`, catch-up, account, string ids, `needs.forbiddenHeaders: true`
  (so `detectInput` reports `available: false, reason: 'transport-unsupported'` on web/TV). Form: portal URL, MAC (validated with
  `MAC_RE`, `00:1A:79:12:34:56`). Secrets `['mac']`.
- `detect()` (DESIGN §3 step 4):

| Input | Score |
|---|---|
| StreamVault conjunction (ValidateAndAddProvider.kt:555-570): path ends in `/get.php` and `username` non-blank and `type` is `m3u\|m3u_plus` and `password` starts with `live.php?` and `stream` + `extension` are present (top level or nested in the password's query) | 95 |
| Path ends in `/play/live.php` with a `stream` + `extension` route | 95 |
| Portal URL containing `/c/` or `stalker_portal` plus a MAC (form field `mac`, or `mac=` in the URL) | 90 |
| A bare `mac=` on an otherwise normal get.php | null (the Xtream probe handles it) |

  The MAC comes from the top-level `mac=`, the nested password query, or (get.php export) the `username`; it is upper-cased.
  `cfg.mac` is `null` when it does not match `MAC_RE` (the form's `validate` reports the error). `portal` = scheme + authority +
  the path before `/get.php` or `/play/live.php` (or the portal path without a trailing slash).

## Budgets (measured, report only)

`./descriptor`: 832 B min + gzip (excl. @tuo/source-core), target ≤ 1 kB.

## Deviations

- The form's MAC field carries `validate: validateMac`, and `MAC_RE` / `validateMac` are exported for the settings screen.

## Not yet

- The root entry (portal client) is phase 2; this package has no `.` export yet.
