# Store listings

What every store submission takes, written once: the listing text, the notes for reviewers, the screenshots and what
each store still needs. How each store treats a free app from an individual is in `docs/platforms.md` (each
platform's **Store**). Listings follow three rules, the ones player listings that pass review keep:

- MonkTV is a player: the text and screenshots show no channel, network, sports or film brand, and never "free TV",
  "all channels" or anything that sells, recommends or links a provider. "Free" describes the app's price only.
- The disclaimer below closes every description.
- Screenshots show only demo content: Blender Studio's open films (CC BY) and invented channels (`pnpm showcase`).

## Text

The app speaks nine languages (README); the listing is written in English and Italian, and the stores show the English
one elsewhere.

**Name**: MonkTV. **Category**: Entertainment on LG, Apple and Amazon; Video Players & Editors on Google Play; Video
on Samsung. **Age rating**: the questionnaires' answers are all "no" (the app has no content of its own); a source can
hold adult channels, which the parental PIN locks.

| Field                         | English                                                                           | Italiano                                                                   |
| ----------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Short (Play, 80)              | Your IPTV, M3U, Jellyfin, Emby and Plex in one library, with a TV guide.          | IPTV, M3U, Jellyfin, Emby e Plex in un’unica libreria, con la guida TV.    |
| Subtitle (Apple, 30)          | Your sources, one library                                                         | Le tue fonti, una libreria                                                 |
| Keywords (Apple, 100 bytes)   | iptv,m3u,m3u8,xtream,playlist,epg,tv guide,jellyfin,media player,live tv          | iptv,m3u,m3u8,xtream,playlist,epg,guida tv,jellyfin,lettore,tv in diretta  |
| Promotional text (Apple, 170) | Movies, series and live channels from the sources you already have, in one place. | Film, serie e canali in diretta dalle fonti che hai già, in un solo posto. |

**Description, English** (plain text; under 4,000 characters; on Google Play add "on Android TV" to the first line;
on LG and Samsung drop "Stalker portals", which TV web engines cannot reach):

```text
MonkTV is a player for the sources you already have: your IPTV subscription (Xtream account or M3U playlist), Stalker portals and your Jellyfin, Emby or Plex server. It puts their movies, series and channels in one library, with a player made for the remote.

• TV guide for live channels
• Posters, plots and cast from TMDB
• Play tries your sources in the order you set; on the title page you can pick another
• Continue watching, lists and profiles, with kids’ profiles and a parental PIN
• Subtitles and audio tracks
• One stream at a time, to stay within your provider’s connection limit

Free, with no ads and no account. Your sources, passwords and links stay on this device.

MonkTV is a media player only. It does not include, provide or sell any channels, films, series, playlists or subscriptions, and it is not affiliated with any content provider. Add only sources you have the right to use.

This product uses the TMDB API but is not endorsed or certified by TMDB. The films in the screenshots are the Blender Foundation’s open movies (CC BY).
```

**Descrizione, italiano** (same rules):

```text
MonkTV è un lettore per le fonti che hai già: il tuo abbonamento IPTV (account Xtream o playlist M3U), i portali Stalker e il tuo server Jellyfin, Emby o Plex. Riunisce film, serie e canali in un’unica libreria, con un player fatto per il telecomando.

• Guida TV per i canali in diretta
• Locandine, trame e cast da TMDB
• Riproduci prova le fonti nell’ordine che scegli tu; nella pagina del titolo puoi sceglierne un’altra
• Continua a guardare, liste e profili, con profili per bambini e PIN parentale
• Sottotitoli e tracce audio
• Un solo stream alla volta, per rispettare il limite di connessioni del provider

Gratuito, senza pubblicità e senza account. Fonti, password e link restano su questo dispositivo.

MonkTV è solo un lettore multimediale. Non include, fornisce né vende canali, film, serie, playlist o abbonamenti, e non è affiliato ad alcun fornitore di contenuti. Aggiungi solo fonti che hai il diritto di usare.

Questo prodotto usa le API di TMDB ma non è approvato né certificato da TMDB. I film nelle schermate sono gli open movie della Blender Foundation (CC BY).
```

## Notes for reviewers

Every store needs something to play. The test playlist (the website's `public/test.m3u`, served at
https://getmonktv.github.io/website/test.m3u with CORS open) holds two vendor test channels and six open-licence or
public-domain films with no violent or adult scenes, each named and dated as TMDB has it, since the app finds films by
name and year (Spring and Sprite Fright are left out: TMDB's search does not return the first and dates the second
2024). Every entry played in the web build from that address on 17 Dec 2026. Re-check its links before each submission:
their hosts can change. LG's QA tests from Korea. No lawful public Xtream or Stalker test account exists, so those
sources are explained, not shown.

```text
MonkTV is a media player with no content of its own. To try it, add our test playlist of openly licensed and public-domain media:
1. Open Settings (the last icon in the side menu; on a phone, the gear at the top of Home) › Sources › Add source › Paste any link.
2. Enter https://getmonktv.github.io/website/test.m3u and confirm. The playlist updates in a few seconds.
3. The TV section (the radio-waves icon; the TV tab on a phone) has two test channels. Search finds the films, for example Tears of Steel or His Girl Friday.
A Jellyfin server can be tried with Jellyfin's public demo: Add source › Jellyfin server, server https://demo.jellyfin.org/stable, user "demo", empty password (the demo resets daily).
Xtream accounts and Stalker portals come from a user's TV provider; no lawful public test account exists. They fill the same library and player as the playlist.
MonkTV opens one stream at a time on purpose: a provider counts every open stream.
The app collects no data and has no account, ads or in-app purchases.
```

Store builds (`MONKTV_TRAILER_EMBED=1`) carry no downloads: Apple's guideline 5.2.3 forbids "the ability to
save, convert, or download media from third-party sources" without their authorization, and the user's sources are third parties to it. The
Android ones then ask for no foreground service and no notifications.

## Screenshots

`docs/store/tv-*.jpg`: the TV stills of `docs/media/` at 1920×1080, under 500 KB each, which every TV store takes
(LG up to 6, Samsung exactly 4, Amazon 3–10, Google Play TV and Apple TV). After `pnpm showcase`, make them again:
`for n in home title player guide; do ffmpeg -y -i docs/media/tv-$n.webp -q:v 3 docs/store/tv-$n.jpg; done`.

## Still to do

- **LG, Samsung**: the store packages must leave `config.updates` off (apps/web/src/main.tsx): the store updates them.
- **Everywhere**: the support e-mail is getmonktv@gmail.com, also on the privacy page. The privacy page
  (https://getmonktv.github.io/website/privacy/) is in Settings › About › Privacy policy: opened in the browser, or as a
  QR code on a TV (Google Play wants it in the app).
- **EU stores (Apple, Google)**: declare non-trader. It holds while the app earns nothing through the store; a paid
  account sold later makes the publisher a trader, whose address and phone are shown.
- **LG**: the tile colour is flat `#0F0D0B`, as are the webOS icons' and the 400×400 store icon's grounds
  (`docs/store/lg-icon-400.png`, written by `scripts/icons.ts`), since LG rejects an icon whose background differs from
  the tile; the splash is the mark lit on Night, not a black screen (`docs/design.md` › App icon and assets); the UX
  scenario on LG's template; the account's e-mail, which the store's API shows: getmonktv@gmail.com, not a personal
  one. Seller Lounge refuses a package under 1.0.0, so the LG submission waits for the end of the alpha.
- **Google Play**: the 512×512 icon (full square), the 1024×500 feature graphic, phone screenshots at an accepted
  ratio, the 12-tester closed test.
- **Amazon**: the 1280×720 Fire TV icon and the 1920×1080 background with the logo inside Amazon's safe areas
  (`docs/design/brand/tv-tile-*` overflow them); Vega's 512×512 package icon (`apps/vega/manifest.toml` has none).
- **Apple**: iPhone (1206×2622) and 13-inch iPad (2064×2752) screenshots; the Apple TV privacy text.
- **Samsung** (US only): the 512×423 icon, the 1920×1080 logo and background under 300 KB each, the App UI
  Description on Samsung's template, and the author certificate, backed up for every future update.
