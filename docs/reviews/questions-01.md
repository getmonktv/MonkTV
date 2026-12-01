# Domande Q1-Q9: cosa fanno gli altri

27-11-2026. Proposte dei giudici (`GIUDICI-01.md`) contro le risposte verificate sui concorrenti. Percorsi relativi ai cloni in `scratchpad/peers`.

## Cos'è StreamVault-IPTV

- **Piattaforme:** solo app Android nativa: prima Android TV, poi telefono e tablet. minSdk 25 (Android 7.1), targetSdk 36. Non esiste una versione web, Tizen, webOS o iOS.
- **Stack:** Kotlin con Media3 1.11 (ExoPlayer con moduli HLS, DASH, SmoothStreaming e RTSP), un AAR FFmpeg compilato in locale per l'audio mp2 e libtorrent4j per la riproduzione via BitTorrent.
- **Funzioni di sistema:** MediaSession, PiP, Chromecast, http in chiaro abilitato apposta.
- **Licenza:** "Source-Available Non-Commercial" scritta da loro. Non è approvata OSI, vieta l'uso commerciale ed è share-alike. **Non copiamo codice da lì.**
- **Cosa ci serve:** quasi niente per il web, salvo l'idea dei server Python per i casi limite di HLS e TS.

## Q1. Runtime minimi e target di compilazione

| App | Scelta |
|---|---|
| Stremio | Tizen 2021+, LG 2020+. Babel compila in ES5 (`webpack.config.js:52-62`) |
| Jellyfin | ultime 2 versioni dei browser + iOS >10 + vecchi Chrome per le TV. CI con `es-check` in ES5 (`.escheckrc`) |
| ARVIO | default di Next 15 (Safari 12). Lo script di avvio è ES5 "per Tizen 4 / webOS 4" (`lib/deviceClass.ts:45`) |
| Vibo | circa ES2015, senza `?.` né `async`. Nessun anno di modello dichiarato |
| StreamVault / nativi | non applicabile |

**Cosa ne deduciamo:** Tizen 2020-21 e webOS 5 sono il pavimento comune; tutti abbassano la sintassi per le TV.

**Proposta dei giudici:** browser evergreen, Safari 17.1+, Tizen 2020+, webOS 5+. **Confermata in parte.** Gli anni delle TV sono confermati. Safari 17.1 è più alto di tutti i concorrenti, quindi la correggiamo: Safari 17.1+ ha il supporto pieno (hls.js su ManagedMediaSource), mentre iOS 15-17.0 funziona "best effort" con l'HLS nativo, che c'è già in D5. Target ES2017 (Chromium 68), con `?.` e `??` abbassati, e `es-check` in CI anche sulle librerie, come fa Jellyfin.

## Q2. Sottotitoli SRT e TTML sul web

| App | Scelta |
|---|---|
| Stremio | convertitore SRT→VTT suo + vtt.js, oppure conversione sul server. Niente TTML (`subtitlesConverter.js`) |
| Jellyfin | il server converte tutto in VTT. Nessun parser nel client (`browserDeviceProfile.js:1609`) |
| ARVIO | parser piccolo suo da SRT/ASS a VTT, poi `<track>` da Blob. Niente TTML (`lib/playerSubtitles.ts`) |
| Vibo | nessun sottotitolo esterno |
| StreamVault | parser di Media3, TTML compreso |

**Cosa ne deduciamo:** SRT lo supportano tutti, TTML nessuno sul web. Noi non abbiamo un server che converte.

**Proposta dei giudici:** (b) `media-captions` dopo la verifica, (c) solo WebVTT nel frattempo. **Contraddetta in parte:** chi ha un player web senza server gestisce SRT fin da subito. **Proposta corretta:** SRT in v1 con `media-captions` (libreria collaudata, come chiede la regola del pacchetto), da verificare prima. TTML fuori, tranne quando il motore è Shaka.

## Q3. Licenza

| App | Licenza |
|---|---|
| Stremio | UI GPL-2.0. Il modulo player `stremio-video` e il core sono **MIT** |
| Jellyfin | web GPL-2.0+, wrapper TV MPL-2.0 |
| ARVIO | Apache-2.0 |
| VLC | app GPL, il motore libVLC è **LGPL**, così altri possono incorporarlo |
| StreamVault | non commerciale, non OSI |
| Vibo | proprietaria |

**Cosa ne deduciamo:** le app sono copyleft, mentre i moduli player pensati per essere riusati sono permissivi.

**Proposta dei giudici:** MIT o Apache-2.0. **Confermata.** Suggerimento: MIT come `stremio-video`, oppure Apache-2.0 se vogliamo la clausola sui brevetti. Il file NOTICE delle dipendenze Apache serve comunque.

## Q4. ASS/SSA sul web

| App | Scelta |
|---|---|
| Stremio | libass-wasm (fork di Octopus) caricato in lazy sul desktop. **Sulle TV usa un renderer canvas suo** (`usesCanvasASS.js`) |
| Jellyfin | libass-wasm in lazy, attivo per default, anche sulle TV |
| ARVIO / Vibo | nessun renderer: ARVIO riduce l'ASS a testo VTT, Vibo non lo gestisce |
| Nativi | libass ovunque (Kodi, VLC, OwnTV, Wholphin) |

**Cosa ne deduciamo:** chi ha molto ASS (debrid, anime) usa libass in WASM, in lazy; chi fa solo IPTV no. Sulle TV il WASM pesa: Stremio ha scritto un renderer apposta.

**Proposta dei giudici:** pacchetto opzionale `@monktv/player-subs-ass` con JASSUB. **Confermata**, con due aggiunte. Il pacchetto resta spento sui runtime TV finché non è provato su un dispositivo. Senza il pacchetto, l'ASS viene ridotto a testo semplice con lo stesso parser di Q2, come fanno ARVIO e Stremio.

## Q5. Integrazione con la piattaforma web

| App | Media Session | PiP | Fullscreen | AirPlay | Cast |
|---|---|---|---|---|---|
| Stremio | sì | no | sì | no | SDK Google Cast |
| Jellyfin | sì | sì | sì | sì | SDK Google Cast |
| ARVIO | sì | sì | sì | sì, ma **non con MSE** | Remote Playback API |
| Vibo | no | no | sì | no | no |
| Nativi | sì | quasi tutti | – | – | solo StreamVault e VLC |

**Cosa ne deduciamo:** fullscreen e Media Session ci sono quasi ovunque e costano poco; il cast è un prodotto a parte. AirPlay non funziona con MSE (ARVIO).

**Proposta dei giudici:** nessuna, la domanda era aperta. **Proposta:** in v1 fullscreen, Media Session, PiP e AirPlay, ciascuno attivato solo se il browser lo supporta. Remote Playback e Chromecast vanno dopo, come plugin.

## Q6. Demo e banco prova

| App | Scelta |
|---|---|
| Stremio | nessuna demo. Anteprima su GitHub Pages per ogni branch |
| Jellyfin | l'app stessa fa da banco. TV provate a mano (Tizen Studio, `ares-*`) |
| ARVIO | node:test, script Playwright, server di fixture con ffmpeg |
| StreamVault | emulatori in CI, server Python per i casi limite |
| Vibo | emulatore Tizen, che però "non riproduce video per scelta" |

**Cosa ne deduciamo:** nessuno ha Storybook o test e2e sulle TV. I server di fixture sono la norma.

**Proposta dei giudici:** pagina Vite in TypeScript adesso, React e React Native Web nella fase 2. **Confermata.** Aggiunta: demo pubblicata per branch su un URL https (come Stremio), apribile dalle TV senza installare nulla. Servono TV vere: l'emulatore Tizen non riproduce video.

## Q7. App TV ospitate o pacchettizzate

| App | Scelta | Stream http:// |
|---|---|---|
| Jellyfin Tizen | pacchetto `.wgt`, `access origin="*"` | funzionano |
| Jellyfin webOS | iframe verso il server dell'utente, spesso in http | funzionano |
| ARVIO | ospitata in https | bloccati: servono relay e proxy, altrimenti messaggio "Blocked" |
| Vibo | pacchettizzata su LG, ospitata **in http** su Titan | funzionano |
| StreamVault | nativa, http in chiaro abilitato apposta | funzionano |

**Cosa ne deduciamo:** un'app ospitata in https non riproduce gli stream IPTV http senza un proxy.

**Proposta dei giudici:** nessuna, la domanda era aperta. **Proposta:** pacchettizzare su Tizen e webOS. Ospitare solo dove non si può pacchettizzare (Titan), e in quel caso lo decide l'app. Il player segnala il mixed content con un errore certo, come in D4.

## Q8. HLS su Safari/iOS e sulle TV

| App | Safari/iOS | TV |
|---|---|---|
| Stremio | prima hls.js | nativo (AVPlay, luna) |
| Jellyfin | nativo su iOS. Su Safari desktop nativo per il VOD, hls.js per il live | sempre nativo |
| ARVIO | prima il nativo, poi hls.js. hls.js quando servono header | prima hls.js |
| Vibo | prima il nativo | prima il nativo |

**Cosa ne deduciamo:** su Safari la maggioranza parte dal nativo; sulle TV Jellyfin e Stremio usano il nativo, che gestisce meglio il seek nel live.

**Proposta dei giudici:** prima il nativo, con l'ordine modificabile dall'app. **Confermata per Safari. Contraddetta per le TV:** la regola di D5 chiede `'ManagedMediaSource' in window`, che su Tizen e webOS è falso, quindi le TV finirebbero su hls.js. **Correzione:** le tabelle `/caps/tizen` e `/caps/webos` impostano un `engineOrder` predefinito con il nativo per primo.

## Q9. Budget di dimensione

| App | Scelta |
|---|---|
| Stremio | hls.js completo nel bundle principale. Caricato in lazy solo libass. Nessun budget |
| Jellyfin | `import()` di hls.js completo, un chunk per pacchetto, analizzatore del bundle. Nessun budget |
| ARVIO | `import()` di hls.js, dashjs e mpegts.js, prefetch dopo l'apertura della pagina dettagli. Nessun budget |
| Vibo | hls.js light (~386 KB) caricato in lazy con un tag `<script>`. Nessun budget |

**Cosa ne deduciamo:** il peso vero sta nelle librerie, non negli adapter da 3 kB. Il lazy è la norma; budget, nessuno.

**Proposta dei giudici:** alzare il budget dei motori a 5 kB oppure ristrutturare il chunk condiviso. **Confermata**, scegliendo la via più semplice: alzare a 5 kB, perché non vale la pena ristrutturare per 2 kB. In più si aggiunge un budget di scenario, "app con solo `<video>` ≤ 20 kB gzip", così il dato di oggi diventa un limite contro le regressioni.
