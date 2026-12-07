# Decisions

Product decisions the owners took, and what is planned for later. Add every new decision here, in the commit that
applies it, so both owners and their agents share it.

## Decided

- **Free everywhere.** MonkTV is open source and free on every device, in every build, with every essential feature.
  No ads, no data sold, no build or feature that only paying users get for watching.
- **No server or proxy for streams, ever.** No relay, converter or transcoder of ours: bandwidth, provider bans of
  datacenter IPs, credentials passing through us and legal risk rule it out.
- **The browser says why.** When the web app cannot play a stream or load a list, it names the cause (HTTP on an HTTPS
  page, a provider without CORS, a format the browser cannot decode, headers a browser cannot send) and offers the
  native or desktop app for that device. It never just says "unsupported".
- **The Library's lists are the user's own**, kept on the device: Watchlist, Favourites and the lists the user makes,
  only to keep titles in order. They never appear on Home; Home's rows live in Settings, a separate thing (Dec 2026).
- **ARVIO is the reference** for UX (CLAUDE.md); better is welcome, extras that stray from it are not.
- **Menu order** on wide screens and TVs: Search, Home, Movies, Series, TV, Library, Settings. TV sits with the other
  things to watch, before the Library (ARVIO, which has no Movies and Series sections, puts it after its Library)
  (Dec 2026).
- **Phones' menu**: Home, Browse (Movies and Series on one page, a Film | Series switch), TV, Library, and Search apart
  at the bar's end as a round button, iOS 26's search tab (the system's own on an iPhone). Settings stays Home's gear
  (Dec 2026).
- **One search**, started where it was opened (a removable chip: Movies, Series, Channels and its category, My
  library; everything from anywhere else), "Also in" for the rest; no page keeps its own search. On phones a page pulled
  down from its top opens it; no search field or button at the top of pages (Dec 2026).
- **Picture in picture** as ARVIO's (a button, never by itself, never on TVs): in browsers and on desktop first
  (Dec 2026). Only public APIs: on macOS the app's own window turns small, not Apple's private PiP framework. Android
  phones (the activity's PiP through react-native-video) and iPhone (mpv cannot feed AVKit's window without a patched
  libmpv) wait for the owners.

## Later (not now: the app comes first)

- **MonkTV account** (paid, optional, external): created and paid on our website through Ko-fi (as ARVIO's
  memberships); the app only offers "Sign in with MonkTV" and works fully without it. It holds conveniences that need
  our server or cost us money: sync of everything across devices (sources end-to-end encrypted: we cannot read them),
  backup and restore, a new device set up by QR, managing from a phone or the website, "watch on the TV", notifications,
  shared lists, a yearly recap, unlimited history, AI features (translated subtitles, recaps) to evaluate. An expired
  account stops only these; the app keeps working locally. Needs one server of ours for accounts, encrypted sync and
  Ko-fi's webhook only: CLAUDE.md's "no server" rule changes then, for that and nothing else.
- **Supporters** on GitHub Sponsors: Discord roles, alternate app icons, exclusive themes, early betas, credits.
- **Distribution**: first the IPA and APK given directly, so store payment rules do not apply. In the App Store,
  rule 3.1.3(b) may require the account to be purchasable in-app too: decide then.
- **GitHub organization**: move the repo to an organization and make it public (check the git history for secrets
  first, add the licence: Apache-2.0 or MPL-2.0, as GPL conflicts with the App Store; protect the name and logo). Then
  move builds to GitHub Actions (free for public repos, macOS included): checks, e2e, web, desktop, APK, unsigned IPA,
  tvOS, TV packages, published as GitHub Releases. Devices are still tested by hand.
- **Web app**: free, hosted as static files.

The full monetization plan for people: `MonkTV-monetizzazione.pdf` (Dec 2026, shared with both owners).
