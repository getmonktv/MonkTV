# Settings and Onboarding screens (w3-settings)

`screens/settings` and `screens/onboarding` implement DESIGN §5.3 "Settings / Sources", the cold-start onboarding (§5.8),
the TV text-input rules (§5.15) and the §3 probe-outcome messages. Both screens only use `useServices()` (src/contracts),
`src/focus` (norigin), `react-native` and the pure helpers of `@tuo/source-core`. Nothing under `src/{data,player,platform}`
is imported.

## Files

| File | What it holds |
|---|---|
| `settings/model.ts` | Pure view-model: form fields from a descriptor's `form`/`settings`, validation, `SourceInput` from form values, the live detection preview (`detectInput`), the message for every `AddSourceResult`, "catalog too large (N of M)", account lines, cached `Intl.DateTimeFormat` |
| `settings/AddSource.tsx` | Add-source flow shared by both screens: paste-a-link field, one tab per descriptor, preview, submit → `data.addSource`, outcome and its actions (keep as M3U, try again, done) |
| `settings/controls.tsx` | The look (design A) and the focusable Button/Toggle/Choice/SectionTab/TextField; `ScrollPage` scrolls to the control the remote focuses. TextField: the IME opens on OK only (`tabIndex -1`, norigin `onEnterPress` focuses the input), Back closes the IME first (Backspace still edits), arrows are suspended while it is open (`onArrowPress` returns false) |
| `settings/Sources.tsx` | Sources list: active source, mode banner, re-probe note, account status/expiry/connections, refresh, remove with confirmation, per-source settings (User-Agent disabled on web/TV with the `NETWORK_HEADERS_UNSUPPORTED` text) |
| `settings/Addons.tsx` | add-ons: disclosure, add by URL (secret), on/off, remove, automatic search (off); adult ones masked as the names of locked groups |
| `settings/Sections.tsx` | EPG URLs and offsets (per source and per channel), metadata providers (Cinemeta opt-in with disclosure, TMDB key masked after save), About (TMDB attribution), parental PIN, groups (hide/rename/reorder/lock, 20 per page), player preferences, diagnostics view + export |
| `settings/categories.ts` | `categoryList`: the one rule for the order and the names of the categories (Groups, Movies, Series; Live and Guide can use it) |
| `settings/pin.ts` | 5 wrong tries → 5 min lockout, kept per `UserState.pin` object |
| `settings/prefs.ts` | `SettingsBackend` seam and its key names (`PREF`) |
| `settings/download.web.ts` | Blob + `<a download>` export, called only when `Platform.OS === 'web'` |
| `settings/strings.ts`, `onboarding/strings.ts` | `{it, en}` catalogs (same keys and placeholders, tested) |
| `settings/testkit.tsx` | Test-only harness (real descriptors and meta entries, one `AddSourceResult` per §3 row) |

## Deviations

- **Settings persistence seam.** The §5.18 contracts give screens no prefs or secrets API. Both screens read an optional
  `settings: SettingsBackend` field from `AppServices` (`prefs.ts`: `get/set/del`, write-only `secrets.has/set/del`, and `on` for changes, also when a saved secret has been read) and
  fall back to an in-memory backend for the session. The shell should provide it (kv + the IDB/secure secrets store, §5.7),
  and the data layer should read these keys: `source:<id>:settings` (descriptor `settings` values: `formatPreference`,
  `epgUrl`, `userAgent`), `source:<id>:account` (public account facts recorded at add time), `epg:urls`,
  `epg:offset:<id>` (minutes), `epg:offset:<id>:channels` (`{ [rid]: minutes }`), `meta:<id>:enabled`, `meta:<id>:accepted`,
  secret `meta:<id>:<key>` (e.g. `meta:tmdb:apiKey`), `player:previews`, `player:audioLang`, `player:subLang`, `app:locale`,
  `app:onboarded`.
- **Account status in the list** comes from the `AddSourceResult.account` stored at add time (`source:<id>:account`), because
  `SourceRecord`/`SyncStatus` carry no account facts. The list shows the date the source was added beside them. If the data layer refreshes the account, it can overwrite that key.
- **Keep as M3U.** `AddSourceResult.keepAsM3u` holds the original `{ text: get.php }`, which would be detected as Xtream again.
  The screen resubmits `{ fields: { url } }` instead: the m3u descriptor reads `fields.url`, xtream and stalker read only
  `text`, so the resubmission goes to the M3U path through each descriptor's documented `detect` (tested).
- **Language choice.** There is no locale setter in `AppServices`; onboarding stores `app:locale` and calls
  `nav.replace('live', { locale })`. The shell should apply `params.locale` / `app:locale`.
- **Removing a source** calls `data.removeSource` (the data layer wipes the credential record with source-core
  `wipeSourceSecrets`) and deletes this screen's per-source keys.

## Not yet

- Picking an M3U file (descriptor field kind `file`): on web/TV the field is shown as unavailable and the user pastes the
  playlist text into the link field (detected as M3U text).
- The EPG "Match EPG" review list (stretch in §5.6) and per-channel offsets by name (offsets are set by channel number).
- Phone pairing (native-only, phase 2).

## Notes for the merger

- `src/testing/screens.test.tsx` (w0) asserts the placeholder text `settings`/`onboarding` and renders without norigin
  `init()`; the real screens register focusables, so that smoke test must call `init()` (as these suites do) and check
  only that `screen-<id>` exists.
- RNW's `TextInput` stops the propagation of every keydown, so while the IME is open neither norigin nor the shell's Back
  ladder sees keys; the field handles Back itself (blur) and Backspace edits.
- `Sections.tsx` imports `./download.web` explicitly (not via platform extensions), so every bundler resolves the same file;
  it only runs when `Platform.OS === 'web'`.
