# Librerie per piattaforma

Aggiornato al 27-11-2026. Questo file raccoglie le valutazioni verificate delle librerie di terze parti, piattaforma per piattaforma. L'effetto sulle singole celle è in [`MATRIX-CON-LIBRERIE.md`](./MATRIX-CON-LIBRERIE.md). La matrice di partenza, senza librerie aggiuntive, è [`MATRIX.md`](./MATRIX.md). Il design del pacchetto è in [`../../docs/research/engines.md`](../../docs/research/engines.md).

**Regola del progetto (non negoziabile).** Usiamo solo librerie e player di terze parti collaudati e mantenuti, nel modo in cui la loro documentazione li descrive. Niente patch nostre, niente trucchi, niente soluzioni fatte in casa, niente transcodifica o remux lato client (ffmpeg.wasm, libav.js, mediabunny e simili sono esclusi). Sono ammessi i renderer (per esempio un renderer di sottotitoli), le estensioni ufficiali di un player e i wrapper sottili sopra i player di piattaforma. I wrapper sono preferiti al codice nativo scritto da noi.

**Cosa vuol dire "collaudata".** Usata in produzione da app che sappiamo nominare, con release recenti (nessuna release da più di 18 mesi = scartata), con un issue tracker attivo e una licenza chiara.

**Verdetti**
- **Adottata:** entra nello stack consigliato.
- **Opzionale:** conforme e utile, ma si attiva solo se serve (dimensione, licenza, caso d'uso).
- **In prova:** promettente, ma l'uso in produzione è recente o scarso, oppure non rispetta del tutto la regola. Va provata prima di decidere.
- **Scartata:** non rispetta la regola oppure non aggiunge niente.

Tutte le età delle release sono calcolate al 27-11-2026.

## Lo stack consigliato in breve

| Piattaforma | Motore | Adottate | Opzionali | In prova |
|---|---|---|---|---|
| Android, Android TV, Fire OS | Media3 ExoPlayer 1.11.1 tramite react-native-video 6.19.3 | Media3 (exoplayer, hls, dash, smoothstreaming, rtsp, okhttp, session), libass-android ass-media¹ | libVLC 3.7.8, estensione FFmpeg di Media3 (build ufficiale LGPL o prebuilt Jellyfin GPL-3)¹, Media3 Cast, decoder AV1, sorgente RTMP | NextLib (GPL-3), libmpv jdtech (GPL-3) |
| iOS, iPadOS | AVPlayer tramite react-native-video 6.19.3 | AVPlayer/AVKit, VLCKit 3 (MobileVLCKit 3.7.5, opt-in), Google Cast iOS SDK 4.8.6, AirPlay | expo-video | VLCKit 4, wrapper RN per VLCKit |
| tvOS | AVPlayer tramite react-native-video + react-native-tvos | AVPlayer, TVVLCKit 3.7.4 (opt-in), react-native-tvos | | VLCKit 4 |
| Strato React Native | | react-native-video 6.19.3, react-native-tvos 0.88.1-0 | expo-video, react-native-google-cast | react-native-video v7, expo-libvlc-player |
| Web, Electron, Tizen, webOS, VIDAA | `<video>`, hls.js, Shaka, mpegts.js (AVPlay su Tizen) | hls.js 1.7.4, mpegts.js 1.8.2, Shaka 5.3.6, JASSUB 2.5.38, Cast Web Sender, Remote Playback API, webOSTV.js, @types/tizen-tv-webapis | dash.js 5.3.0, @jellyfin/libass-wasm 4.2.4, imsc 1.1.x | libbitsub 1.13.2 |
| Amazon Vega OS | Vega Media Player | @amazon-devices/react-native-w3cmedia 2.3.5, Shaka con le patch Amazon² | | |
| Desktop (Windows, macOS, Linux) | Electron stock + gli stessi adapter web | Electron 45.5.0 | castLabs ECS (Widevine), WebView2 (solo se si sceglie Tauri) | |

¹ Su Android libass-android e l'estensione FFmpeg si agganciano alla costruzione del player Media3. react-native-video non offre un modo documentato per farlo, quindi con il wrapper scelto non sono raggiungibili. Vedi "Decisioni aperte".
² Patch scritte e documentate da Amazon, non da noi. Serve una conferma esplicita dell'utente che questo passo di build rispetta la regola.

---

## 1. Web e TV web (Chrome/Edge, Firefox, Safari, Tizen, webOS, VIDAA, renderer di Electron/Tauri)

### Adottate

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo |
|---|---|---|---|---|---|
| **hls.js** (`hls.js@1.7.4`) | Apache-2.0 | 1.7.4, 28-10-2026 | jellyfin-web (master 1.7.4, release v12.4 con 1.6.16), ARVIO web. 14,7 milioni di download npm a settimana, 17,1k stelle | HLS VOD, live e LL-HLS con PROGRAM-DATE-TIME e DATERANGE/ID3/emsg. Su webOS copre ciò che l'HLS nativo non fa (velocità ≠ 1.0, PDT). Su Tizen/VIDAA/webOS legge segmenti TS e fMP4 (il transmux in fMP4 è comportamento documentato della libreria). AC-3/E-AC-3 solo se il runtime ha il decoder. WebVTT, IMSC1, CEA-608/708. EME (Widevine/PlayReady/FairPlay) solo con segmenti fMP4 | ~624 KB min (build completa), ~389 KB la build light (senza audio alternativo, sottotitoli, EME). JS puro. Con i bundle ESM va impostato `workerPath` |
| **mpegts.js** (`mpegts.js@1.8.2`) | Apache-2.0 | 1.8.2, 14-08-2026 | ARVIO web. 132k download a settimana, 2,3k stelle. È il successore mantenuto di flv.js (Bilibili) | MPEG-TS live via HTTP(S)/WebSocket con H.264/H.265/AV1, audio AAC, Opus, AC-3, E-AC-3 (passati a MSE). HTTP-FLV live (anche HEVC/AV1). `.m2ts`, ID3 temporizzati, ARIB B24. iOS Safari 17.1+ tramite ManagedMediaSource | ~275 KB. JS puro, MSE anche in Worker |
| **Shaka Player** (`shaka-player@5.3.6`) | Apache-2.0 | v5.3.6, 20-11-2026 (ramo LTS 4.16 ancora mantenuto, v4.16.45) | Google (Chromecast) e molti servizi OTT. 480k download a settimana, 8,3k stelle, 51 issue aperte | DASH e HLS (VOD, live, evento). DRM Widevine/PlayReady/FairPlay via EME, con archiviazione offline. Transmuxer TS integrato (anche in Worker), quindi mux.js non serve. WebVTT/TTML/SRT/CEA-608/708. Profili per Tizen, webOS, Hisense (VIDAA), Xbox, Chromecast | ~700 KB build completa, esistono build solo-DASH e solo-HLS. **Smooth Streaming (MSS) rimosso nella 5.0.** Tizen 2017+ testato attivamente. webOS e VIDAA sono "community-supported, untested" |
| **JASSUB** (`jassub@2.5.38`) | Wrapper JS MIT. Il pacchetto npm dichiara un'espressione composta (LGPL-2.1+ per libass incluso, FTL/GPL per freetype, MIT, Zlib, BSL-1.0) | 2.5.38, 16-11-2026 | vidstack/player, ArtPlayer, Kyoo, Seanime, Blink (client Jellyfin), OpenTogetherTube. 220 package.json la citano su GitHub. 47k download a settimana | ASS/SSA con tutti gli stili (libass, font incorporati) sopra `<video>`, in un worker con WASM + WebGL/OffscreenCanvas. Anche in Electron/Tauri | ~4,4 MB di WASM più i font (un woff2 da 144 KB incluso). Header COOP/COEP consigliati, senza funziona single-thread. Minimi: Chrome 85, Safari 17, Firefox 105. Il file ASS deve arrivare come file esterno. Obblighi LGPL per libass |
| **Google Cast Web Sender SDK** (CAF) | Termini Google APIs | Servito da Google a runtime | stremio-web (CAF con `loadCastFramework=1`), YouTube, molti OTT. jellyfin-web usa invece la vecchia API `chrome.cast` | Su Chrome/Edge desktop e Android: sessione Cast verso Chromecast/Google TV. Il ricevitore legge l'URL, e molti ricevitori decodificano AC-3/E-AC-3 | Script caricato da gstatic, non impacchettabile. Serve un receiver app ID (va bene il Default Media Receiver). Solo Chromium, non su TV web né in Electron |
| **Remote Playback API** (W3C, `HTMLMediaElement.remote`) | Standard W3C, nessuna dipendenza | Funzione del browser | Chrome Android (Cast), Safari (AirPlay) | Selettore AirPlay su Safari per `<video src>` o HLS nativo. Cast di un `<video src>` su Chrome Android | Zero. Va attivata con feature detection. Con MSE di solito non funziona. Supporto browser non riverificato in questo giro |
| **LG webOSTV.js** (oppure `@enact/webos@5.7.0`) | Termini SDK LG (webOSTV.js); Apache-2.0 (@enact/webos) | @enact/webos 5.7.0, 19-11-2026 | App Enact di LG. @enact/webos: 15,8k download a settimana | `webOS.deviceInfo` per il probe delle capacità, `webOS.service.request` (chiamate luna) | webOSTV.js è un piccolo file del vendor. @enact/webos dichiara React 19 e @enact/core come dipendenze: va bene solo se le versioni di React coincidono con quelle dell'app. Evitare il pacchetto non ufficiale `webostvjs` |
| **@types/tizen-tv-webapis** (`2.0.9`) | MIT | 2.0.9, 29-09-2025 (14 mesi, entro il limite) | ~31k download a settimana | Tipi TypeScript per AVPlay, avinfo, productinfo. Il runtime resta il `webapis.js` iniettato da Samsung | Solo tipi. Possono essere indietro rispetto a Tizen 9/10. Non usare il vecchio pacchetto `tizen-tv-webapis` |

### Opzionali

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo |
|---|---|---|---|---|---|
| **dash.js** (`dashjs@5.3.0`) | BSD-3-Clause | 5.3.0, 04-11-2026 | ARVIO web. È il player di riferimento DASH-IF. 1,36 milioni di download a settimana | DASH con CMAF a bassa latenza, Widevine/PlayReady. Probabilmente l'unico motore web mantenuto con **Smooth Streaming**, ora che Shaka 5 lo ha tolto (modulo MSS non riverificato sui documenti) | ~800 KB. Si sovrappone quasi del tutto a Shaka, quindi raddoppia la matrice di test. Dipende da codem-isoboxer 0.3.10 (fermo dal 09-2024) |
| **@jellyfin/libass-wasm** (`4.2.4`, fork di SubtitlesOctopus) | Wrapper MIT, libass LGPL | 4.2.4, 13-01-2026 (10,5 mesi) | jellyfin-web (release v12.4 e master), quindi anche jellyfin-webos e jellyfin-tizen che lo incorporano. Stremio usa un suo fork | ASS con stile sui firmware TV vecchi (Chromium senza OffscreenCanvas), dove JASSUB non parte | WASM 3-5 MB più font. Più lento di JASSUB. Una sola release nel 2026. Il supporto ai TV vecchi è dedotto dall'uso in Jellyfin, non testato da noi |
| **imsc / imscJS** (`imsc`, linea 1.1.x) | BSD-2-Clause | 2.0.0, 21-10-2026. dash.js usa ancora `^1.1.5` | dash.js (1,37 milioni di download a settimana, quasi tutti tramite dash.js) | Resa di TTML/IMSC1 con stile per i motori che non la fanno da soli (`<video>`, hls.js, mpegts.js) | Piccola, JS puro. Fissare la 1.1.x, che è quella in produzione. La 2.0 è appena uscita. Shaka e hls.js gestiscono già IMSC nelle loro pipeline |

### In prova

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo e motivo |
|---|---|---|---|---|---|
| **libbitsub** (`1.13.2`) | MIT | 1.13.2, 01-11-2026 | jellyfin-web dalla 12.0 (08-09-2026): la v12.4 usa la 1.11.0, master la 1.13.0. 8,5k download a settimana, 18 stelle | Sottotitoli PGS (Blu-ray) e VobSub (DVD) sopra `<video>`, anche DVB-SUB e VobSub dentro `.mks`. Backend WebGPU, WebGL2 o Canvas2D in un worker | WASM (Rust), piccolo. Il file `.sup`/`.sub` deve arrivare come file esterno. In produzione solo da ~2,5 mesi: per questo resta in prova. Se fallisce, il ripiego è libpgs |

### Scartate

| Libreria | Motivo |
|---|---|
| libass-wasm / SubtitlesOctopus upstream (`4.1.0`) | Nessuna release dal 04-12-2022. Sostituito da JASSUB e dal fork Jellyfin |
| libpgs (`0.9.0`) | Conforme (Jellyfin 10.10/10.11 la usa ancora), ma libbitsub è il suo fork successore, adottato dallo stesso utente principale, e aggiunge VobSub. Resta solo come ripiego |
| vtt.js (Mozilla, `0.13.0`) | Ferma dal 2017. WebVTT nativo funziona in tutti i browser bersaglio |
| Video.js + VHS (`10.7.0` / `3.17.6`) | Conforme ma ridondante: duplica hls.js e Shaka, nessuna cella in più |
| mux.js (`6.3.0`) | Nessuna release dal 02-2023. Shaka 5 ha il suo transmuxer |
| flv.js (`1.6.2`) | Ferma dal 2021. mpegts.js copre FLV |
| Fork di hls.js di Stremio | È un fork patchato. Usiamo solo upstream |
| @types/chromecast-caf-sender (`1.0.11`) | Ultima release 23-11-2024 (24 mesi). Sono solo tipi, nessun codice a runtime: si possono tenere come comodità, ma non contano come libreria mantenuta |
| Decodifica AC-3/E-AC-3 in WASM per Chrome/Firefox/Electron | Nessuna libreria conforme: sarebbe decodifica fatta in casa nel client, vietata dalla regola. Si tratta come `UNSUPPORTED_CODEC` |

---

## 2. Android, Android TV, Google TV, Fire OS

Tutte le versioni Media3 vanno allineate su un'unica versione. jellyfin-androidtv, Findroid e Wholphin fissano tutti `androidx-media3 = 1.11.1`. react-native-video 6.19.3 usa di default Media3 1.8.0, ma la versione si cambia in modo documentato con `rootProject.ext.media3Version`: la porteremo a 1.11.1.

### Adottate

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo |
|---|---|---|---|---|---|
| **Media3 ExoPlayer** + moduli `exoplayer-hls`, `-dash`, `-smoothstreaming`, `-rtsp` | Apache-2.0 | 1.11.1 stabile, 10-09-2026 (1.12.0-rc01 del 25-11-2026) | Player ufficiale Android. jellyfin-androidtv (4,8k stelle), Findroid (4,3k), Wholphin (3,4k) | Motore base: MKV, HLS/LL-HLS, DASH, Smooth, RTSP, PGS, VobSub, DVB, CEA-608/708. Widevine, PlayReady (solo Android TV), HDR10/DV passati al decoder del dispositivo, passthrough HDMI automatico | Pochi MB, solo JVM, nessun NDK |
| **Media3 OkHttp** (`media3-datasource-okhttp` + OkHttp 5) | Apache-2.0 | 1.11.1, 10-09-2026 | jellyfin-androidtv, Wholphin | Un solo client HTTP per tutte le richieste: header, User-Agent, cookie, interceptor, HTTP/2 | Piccolo. Controllare che OkHttp 5 (KMP) risolva `okhttp-android` |
| **Media3 Session** (`media3-session`) | Apache-2.0 | 1.11.1, 10-09-2026 | jellyfin-androidtv, Findroid, Wholphin | Riproduzione in background, MediaSession, notifica e lock screen, Assistant, tasti media | Piccolo, più un MediaSessionService nel manifest. Con react-native-video la notifica passa dalla sua prop `showNotificationControls` |
| **libass-android ass-media** (`io.github.peerless2012:ass-media:0.5.1`) | MIT (libass ISC; freetype/harfbuzz/fribidi con le loro licenze) | 0.5.1, 11-08-2026 (0.6.0-beta01 dell'11-11-2026) | jellyfin-androidtv (`AssHandler(OVERLAY_OPEN_GL)`), Wholphin, FongMi TV, Fladder, NuvioTV. 91 stelle | ASS/SSA con stile completo sul motore Media3, anche le tracce ASS dentro MKV (`withAssMkvSupport`). Toglie il bisogno di libVLC solo per l'ASS | AAR piccolo più libass nativo (pochi MB per ABI). Integrazione via API pubbliche: `AssHandler` + `AssSubtitleParserFactory` + `withAssMkvSupport` + `AssRenderersFactory` + `AssSubtitleView`. **Non si aggancia attraverso react-native-video** (vedi Decisioni aperte). Pre-1.0, un solo maintainer, README senza istruzioni d'uso (il riferimento è l'integrazione di Jellyfin). Non va combinata con NextLib |

### Opzionali

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo |
|---|---|---|---|---|---|
| **Estensione FFmpeg ufficiale di Media3** (`libraries/decoder_ffmpeg`, compilata con `build_ffmpeg.sh`) | Apache-2.0 + FFmpeg LGPL-2.1+ (lo script non passa `--enable-gpl`) | Segue Media3 1.11.1 | Il prebuilt di Jellyfin è proprio questo modulo. Wholphin compila il suo | DTS (core, anche di DTS-HD), TrueHD (senza oggetti Atmos), AC-3/E-AC-3 ovunque, MP2/MP3 nei TS IPTV. Tutto decodificato in PCM | Build NDK + CMake nella nostra CI, da rifare a ogni aggiornamento di Media3. Audio-only ~1-3 MB per ABI. I decoder vanno elencati in `ENABLED_DECODERS` (`ac3 eac3 dca mlp truehd mp3`), il default è solo vorbis/opus/flac. È la strada più pulita per la licenza (LGPL). Brevetti Dolby/DTS a carico di chi distribuisce l'app. Non su Google Maven |
| **Prebuilt FFmpeg di Jellyfin** (`org.jellyfin.media3:media3-ffmpeg-decoder:1.9.0+1`) | Il POM dichiara **GPL-3.0** | v1.9.0+1, 29-12-2025 (11 mesi) | jellyfin-androidtv e Findroid, entrambi con Media3 1.11.1 | Stessi decoder del modulo ufficiale: flac, alac, pcm, mp3, aac, ac3, eac3, dca, mlp, truehd. Solo audio | AAR ~2,9 MB, normale dipendenza Gradle, si attiva con `EXTENSION_RENDERER_MODE_ON/PREFER`. Compilato contro media3-decoder 1.9.0 (due minor indietro). Licenza GPL-3: serve una revisione legale per un'app non GPL. Da ricontrollare entro 06-2027 |
| **libVLC per Android** (`org.videolan.android:libvlc-all:3.7.8`) | LGPL-2.1 (il POM della libreria; l'app VLC su GitHub è GPL-2.0, da non confondere) | 3.7.8, 23-11-2026 (4.0.0-eap29 in anteprima) | VLC per Android (oltre 100 milioni di installazioni), molti player IPTV | Decodifica software di MPEG-2, VC-1, H.264 Hi10P, MPEG-4 ASP, WMV, RealMedia. DTS/TrueHD decodificati o in passthrough. ASS completo (libass). TS live IPTV, anche MPEG-2/MP2. AV1 software (dav1d) | AAR ~92 MB per tutte le ABI, 20-30 MB per ABI dopo lo split. Motore separato, nessun DRM, HDR/DV peggiore di Media3. Restare sulla 3.x. Da RN si raggiunge solo con un wrapper (expo-libvlc-player, in prova) |
| **Media3 Cast** (`media3-cast` + Play Services Cast) | Apache-2.0 (Play Services: termini Google) | 1.11.1, 10-09-2026 | App di esempio Google. Tra i peer solo ARVIO (con Play Services diretto) | Mittente Chromecast da telefoni Android e Google TV | Richiede Play Services, quindi niente su Fire OS. Da RN si usa react-native-google-cast |
| **Decoder AV1 ufficiale** (`libraries/decoder_av1`, libgav1) | Apache-2.0 | Segue Media3 1.11.1 | Solo Wholphin (compilato da sé) | AV1 software su dispositivi senza AV1 hardware, fino a ~1080p | Build NDK, 1-2 MB per ABI. Utile solo con molti sorgenti AV1 e vecchie Fire TV. Android 10+ ha già un decoder AV1 software di sistema. Stesso problema di aggancio via react-native-video |
| **Media3 RTMP** (`media3-datasource-rtmp`) | Apache-2.0 (LibRtmp-Client LGPL) | 1.11.1 | Nessun utente verificato | Riproduzione `rtmp://` | Piccola libreria nativa. Solo se arrivano sorgenti RTMP |

### In prova

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Motivo |
|---|---|---|---|---|---|
| **NextLib** (`io.github.anilbeesetti:nextlib-media3ext:1.11.1-0.19.0`) | GPL-3.0 | 18-11-2026, una release ogni 1-2 settimane | Next Player (4,8k stelle) | Audio DTS/TrueHD/AC-3 decodificato, AV1 via dav1d, fallback software H.264/HEVC/VP8/VP9 via FFmpeg, ASS con libass | Solo se il progetto diventa GPL. Un solo maintainer. Prende il controllo dei sottotitoli (incompatibile con ass-media) |
| **libmpv jdtech** (`dev.jdtech.mpv:libmpv:1.1.0`) | Il POM dichiara GPL-3.0-or-later | v1.1.0, 15-11-2026 | Findroid | Stessa copertura di libVLC (DTS/TrueHD, ASS, TS live, AV1, MPEG-2/VC-1/Hi10P) | GPL-3, quindi non per un'app closed-source. Nessun DRM. Preferire libVLC |

### Scartate

| Libreria | Motivo |
|---|---|
| Media3 Cronet | Nessun guadagno sulla matrice rispetto a OkHttp. Richiede Play Services, che Fire OS non ha |
| Media3 UI Compose | Nessuna capacità in più: i controlli li disegniamo in JS |
| Estensioni ufficiali VP9, Opus, FLAC, IAMF, MPEG-H, MIDI | Nessuna cella da cambiare, solo costo di build |
| mpv-android-lib (abdallahmehiz) ed estensioni Wholphin | Ognuna usata da una sola app. Licenze dichiarate fuorvianti. Duplicano libmpv jdtech e il decoder Jellyfin |
| ExoplayerHdrUtils (DV P7→P8 con libdovi) | Riscrive il bitstream dentro la pipeline: vietato dalla regola. Adozione quasi nulla |
| Branch ExoPlayer patchati da Amazon per Fire TV | Sono patch: vietati |

---

## 3. iOS, iPadOS, tvOS

### Adottate

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo |
|---|---|---|---|---|---|
| **AVPlayer / AVKit** (AVPlayerViewController, AVContentKeySession, AVRoutePickerView) | SDK Apple | Con iOS/tvOS 26 | Tutte le app di streaming iOS/tvOS. È il motore sotto react-native-video ed expo-video | HLS (TS/fMP4), LL-HLS, MP4/MOV. FairPlay. HDR10, HLG, DV P5/P8 con segnalazione allo schermo, "Adatta contenuto" su tvOS. AC-3/E-AC-3/Atmos. PiP, AirPlay, Now Playing. WebVTT/IMSC1/CEA-608/708 | Zero MB. Lo raggiungiamo tramite react-native-video, senza codice nativo nostro |
| **VLCKit 3** (CocoaPods `MobileVLCKit 3.7.5`, `TVVLCKit 3.7.4`) | LGPL-2.1-or-later | MobileVLCKit 3.7.5 del 31-10-2026, TVVLCKit 3.7.4 del 30-09-2026 | VLC per iOS e Apple TV sull'App Store: il ramo `3.7.x` di vlc-ios (ultimo commit 21-11-2026) fissa esattamente questi due pod. Swiftfin fino alla 1.6 | MKV, TS live IPTV, DASH in chiaro, DTS/DTS-HD e TrueHD decodificati in PCM, ASS con libass, PGS, sottotitoli esterni SRT/ASS (`addPlaybackSlave`) | Stima +25-40 MB all'app arm64 (da misurare). Solo CocoaPods. API Objective-C, serve un componente RN che la ospiti. Nessun DRM, nessuna segnalazione HDR/DV, niente AirPlay video, niente PiP sulla 3.x (dedotto). LGPL con xcframework statico: serve parere legale. **Opt-in** |
| **Google Cast iOS Sender SDK** (SPM `google-cast-ios-sdk 4.8.6`) | Manifest Apache-2.0, binario con termini Google | 4.8.6, 22-09-2026 | SDK ufficiale Google. Swiftfin 1.7.1 fissa la 4.8.6 | Mittente Cast da iPhone/iPad verso Chromecast/Google TV | Qualche MB. Servono `NSLocalNetworkUsageDescription` e `NSBonjourServices` (`_googlecast._tcp`). Nessun SDK per tvOS. Da RN si usa tramite react-native-google-cast |
| **AirPlay** (AVRoutePickerView, `allowsExternalPlayback`) | SDK Apple | Con iOS/tvOS 26 | Ogni app AVPlayer | AirPlay video da iPhone/iPad (il ricevitore legge l'URL). Su tvOS solo instradamento audio | Zero. Solo con AVPlayer: con VLCKit c'è solo il mirroring. In react-native-video i `textTracks` esterni disattivano AirPlay |

### In prova

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Motivo |
|---|---|---|---|---|---|
| **VLCKit 4** (pod `VLCKit 4.0.0a26`) | LGPL-2.1-or-later | 4.0.0a26, 09-11-2026 (alpha circa mensili) | Linea di sviluppo di VLC per iOS (master), non la build App Store | Le stesse celle di VLCKit 3, API libVLC 4 (PiP dichiarato, non verificato) | Solo alpha, API che cambia tra un'alpha e l'altra. Non va in produzione prima della 4.0 stabile |

### Scartate

| Libreria | Motivo |
|---|---|
| MPVKit (`1.1.0-n9.0.2`) | Il README la sconsiglia per la produzione. L'uscita Metal dipende da una patch mpv non unita |
| MPVUI (`0.11.0`) | Usata da Swiftfin 1.7.1, ma ha poche settimane, un solo maintainer e un binario libmpv GPL |
| KSPlayer (`5.6.2`) | GPL o licenza a pagamento. Il percorso MKV→AVPlayer è un remux lato client |
| AetherEngine (`7.76.0`) | Ripacchettizza con FFmpeg verso AVPlayer: è un remux lato client, vietato |
| swift-ass-renderer (`1.3.1`) | Ultima release 21-12-2024 (oltre 18 mesi), nessun utente noto |
| AVPlayerViewController-Subtitles (`1.4.0`) | Solo SRT, nessun utente in produzione dimostrabile |

---

## 4. Strato React Native (wrapper su cui costruisce `@monktv/player`)

Le due ricerche (iOS e React Native) davano verdetti opposti su react-native-video ed expo-video. La scelta per il pacchetto è **react-native-video 6.19.3 come wrapper principale, expo-video opzionale**. Motivo: il pacchetto deve servire Android, iOS e tvOS con un solo wrapper, e react-native-video copre più celle (sottotitoli esterni su Android, IMA, RTSP, DRM su entrambe le piattaforme). Le API delle tracce di expo-video non esistono su tvOS e expo-video non accetta sottotitoli esterni. Il ragionamento completo è in `engines.md`, sezione 0.

### Adottate

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo |
|---|---|---|---|---|---|
| **react-native-video** (`6.19.3`) | MIT | 6.19.3, 18-09-2026. Repo aggiornato il 27-11-2026 | 664k download a settimana, 7,8k stelle, 38 issue nuove negli ultimi 30 giorni. Discord mantiene un fork pubblico. Supporto commerciale da TheWidlarzGroup | Android: Media3 (HLS, DASH, Smooth attivi; RTSP con il flag gradle `RNVideo_useExoplayerRtsp=true`; IMA con `RNVideo_useExoplayerIMA=true`). iOS/tvOS/visionOS: AVPlayer. DRM Widevine/PlayReady/ClearKey (Android) e FairPlay (iOS). Header della sorgente. Selezione tracce audio/testo per lingua, titolo o indice. Sottotitoli esterni SRT/TTML/VTT. Background, notifica, PiP, `bufferConfig`, cache | Nessun codice nativo nostro: pod, flag gradle, config plugin Expo. Sulla New Architecture gira tramite interop. Linea in manutenzione mentre il lavoro va sulla v7. **Limiti documentati:** i `textTracks` esterni non funzionano con HLS su iOS e disattivano AirPlay; le doc di `selectedAudioTrack`/`selectedTextTrack` elencano Android, iOS e visionOS, non tvOS (da provare); nessun flag per l'estensione FFmpeg (l'unica strada è `RNVideo_buildFromMedia3Source`, cioè compilare Media3 noi: esclusa); nessun probe dei codec |
| **react-native-tvos** (`0.88.1-0`, alias di `react-native`, più `@react-native-tvos/config-tv`) | MIT | 0.88.1-0, 03-11-2026 (0.89.0-0rc2 su `next`) | 110k download a settimana, 1,4k stelle. La guida TV di Expo la usa. Streamyfin 0.88.1-0 | Target tvOS per React Native, motore del focus e telecomando per Android TV/Fire TV, `TVFocusGuideView` | Sostituisce `react-native` nel package.json e va tenuta allineata alle versioni RN. Ogni dipendenza nativa deve compilare per tvOS |

### Opzionali

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo e limiti |
|---|---|---|---|---|---|
| **expo-video** (`58.0.14`) | MIT | 58.0.14, 11-11-2026 (la data "modified" del 25-11 viene dalle canary) | 4,1 milioni di download a settimana. Sostituto ufficiale di expo-av | Media3 su Android, AVPlayer su iOS/tvOS (podspec tvOS 16.4+), `<video>` sul web. Header, DRM (Widevine/PlayReady/ClearKey, FairPlay con `certificateUrl`), AirPlay, PiP, background, metadati Now Playing, cache | Nessun campo per sottotitoli esterni (`VideoSourceObject` non ha tracce testo). API delle tracce solo Android e iOS, non tvOS né web. Niente pubblicità, niente RTSP. Alternativa per app semplici solo-Expo. Non usare insieme a react-native-video |
| **react-native-google-cast** (`4.9.1`, `5.0.0-beta.0` su `next`) | MIT (SDK Cast con termini Google) | 4.9.1, 26-07-2025 (**16 mesi**). 5.0.0-beta.0 del 04-09-2026 | 82k download a settimana, 710 stelle, 25 issue nuove da 06-2026 | Mittente Chromecast da Android e iOS (avvolge gli SDK ufficiali), `CastButton`, eventi di sessione | Play Services su Android, permesso rete locale su iOS. Niente Fire TV, niente tvOS. La versione stabile supera i 18 mesi il **26-01-2027**: se entro allora non esce una 5.0 stabile, scende a "in prova". La ricerca iOS la dava adottata: qui è opzionale perché il Cast è una funzione a parte, dietro un flag |

### In prova

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Motivo |
|---|---|---|---|---|---|
| **react-native-video v7** (`7.0.0-beta.14` + `react-native-nitro-modules`, `@react-native-video/drm`) | MIT | beta.14, 20-11-2026. Nessuna stabile | Stessa comunità della v6, nessun uso documentato in produzione della beta | Player separato dalla vista (`useVideoPlayer`/`VideoView`), preload, `replaceSourceAsync`, plugin DRM, web via video.js | Beta. La selezione della traccia audio è documentata solo su `WebVideoPlayer` ed è sperimentale. Niente RTSP né Smooth come flag. Niente pubblicità nel core. Sottotitoli esterni iOS solo VTT. Il dist-tag `next` punta a una vecchia alpha (12-2025): installare `@beta` o una versione esatta |
| **expo-libvlc-player** (`58.0.25`) | MIT (porta con sé libVLC/VLCKit LGPL-2.1+) | 58.0.25, 25-11-2026 | 42 stelle, 2,3k download a settimana, nessuna app nota. Il proprietario ha 1.061 commit, nessun altro più di 5: un solo maintainer | libVLC su Android/Android TV, VLCKit su iOS e Apple TV (prebuild con `EXPO_TV=1`). Tracce, `slaves` (audio/sottotitoli esterni), ritardi, opzioni VLC (`:http-user-agent`), PiP e background via config plugin | **Non soddisfa ancora "usata in produzione".** È l'unico wrapper libVLC mantenuto con target TV e config plugin. Serve la firma esplicita dell'utente. Niente header HTTP arbitrari |

### Scartate

| Libreria | Motivo |
|---|---|
| react-native-vlc-media-player (`1.0.98`) | Ultima release npm 28-11-2025, il repo è 4 versioni avanti senza pubblicare. Il podspec fissa MobileVLCKit/TVVLCKit **3.5.1** (VLC stesso usa 3.7.5) e cambiarlo vorrebbe dire un fork. Poca attività. Le due ricerche erano in disaccordo (in prova / scartata): prevale lo scarto perché non si può usare senza modificarlo |
| expo-mpv (`0.1.27`) | GPL-3.0-only, 192 download a settimana, nessun utente |
| expo-av (`16.0.8`) | Deprecato a favore di expo-video ed expo-audio |
| react-native-video per Windows (cartella `windows/` della 6.19.3) | Backend comunitario per la vecchia architettura, nessuna app nota, la v7 lo abbandona |

---

## 5. Amazon Vega OS

### Adottate

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo |
|---|---|---|---|---|---|
| **@amazon-devices/react-native-w3cmedia** (`2.3.5`) | Proprietaria (npm dice solo "See license in LICENSE": leggere il testo prima del rilascio) | 2.3.5, 29-10-2026 | 13k download a settimana. È l'API media obbligatoria per le app RN su Vega | `HTMLMediaElement` W3C per i file progressivi (URL mode). Superficie MSE/EME per Shaka | Solo SDK Vega. Adapter in TypeScript puro dalla nostra parte. Nota: `engines.md` scriveva `w3c-media`, il nome giusto è `w3cmedia` |
| **Shaka Player con le patch Amazon per Vega** | Apache-2.0 upstream. Licenza dei file di patch Amazon non riverificata | Upstream 5.3.6 (20-11-2026). Le versioni fissate da Amazon (4.6.18 / 4.3.6) **non** sono state riconfermate in questo giro | App di esempio Amazon per Vega. Upstream: 480k download a settimana | HLS, DASH, Smooth su MSE w3cmedia. Widevine/PlayReady via EME. Tracce, ABR, sottotitoli esterni | Passo di build che applica le patch Amazon a un tarball Shaka fissato. Non possiamo modificare né portare le patch, e restiamo sulle versioni Amazon. Diverge dall'adapter Shaka 5.x del web. **Serve il via libera esplicito dell'utente** |

### Scartate

| Libreria | Motivo |
|---|---|
| hls.js su Vega | La guida Amazon chiede di modificare `SourceBuffer.appendBuffer` e disattivare worker e sottotitoli: patch fatte in casa, vietate |
| dash.js su Vega | Stesso motivo: richiede modifiche a mano |
| mpegts.js su Vega | Mancano Fetch `ReadableStream` e i worker |

---

## 6. Desktop (Windows, macOS, Linux)

Il design di partenza diceva "libmpv dentro Electron o Tauri". Nessun modulo collaudato lo offre: l'unico modo è scrivere una shell nativa nostra (finestra figlia, composizione, IPC), che la regola vieta. Il desktop diventa quindi **RN Web dentro Electron stock**, con gli stessi adapter web dei browser.

### Adottate

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo |
|---|---|---|---|---|---|
| **Electron** (`45.5.0`) | MIT | 45.5.0, 44.11.6 e 43.8.13 il 24-11-2026; 46.0.0-alpha.14 il 27-11-2026 | VS Code, Slack, Discord, Figma desktop | Lo stesso Chromium su tutti e tre i sistemi, quindi gli stessi adapter (`<video>`, hls.js, Shaka, mpegts.js, JASSUB). H.264/AAC/MP3 attivi (`proprietary_codecs = true`, `ffmpeg_branding = "Chrome"` in `build/args/all.gn`), più VP9/AV1/Opus. HEVC hardware da Electron 22 secondo una guida comunitaria (da verificare sul dispositivo). Header e User-Agent con `session.webRequest` / `setUserAgent` | 80-100 MB per installer. Nessun codice media nativo. Brevetti dei codec a carico di chi distribuisce. Niente AC-3/E-AC-3/DTS/TrueHD, niente PGS, niente RTSP, niente CDM Widevine |

### Opzionali

| Libreria | Licenza | Ultima release | Chi la usa | Cosa aggiunge | Costo |
|---|---|---|---|---|---|
| **castLabs Electron for Content Security (ECS)** (`castlabs/electron-releases#v45.2.1+wvcus`) | MIT (fork), CDM Widevine proprietario di Google scaricato a runtime | v45.2.1+wvcus, 05-11-2026 (v44.10.1 e v43.8.6 il 04-11, v46 alpha il 07-11) | Clienti DRM di castLabs. Nessuna app pubblica nominabile. 304 stelle | Widevine EME con VMP su Windows e macOS. Sostituto diretto di Electron | Stessa dimensione di Electron. Chiamare `components.whenReady()` prima della finestra. In produzione serve la firma VMP tramite castLabs EVS (account). Su Linux niente VMP. Solo Widevine L3, quindi licenze di solito a risoluzione limitata. Rimane indietro rispetto alle patch upstream (45.2.1 contro 45.5.0). Da attivare solo se servono contenuti DRM |
| **Microsoft Edge WebView2** (solo se si sceglie Tauri) | Runtime Microsoft proprietario, redistribuibile | Evergreen, segue Edge stabile | Nuovo Outlook, Teams 2.x, la shell Windows di Stremio (stremio-shell-ng 5.0.28) | Codec Chromium su Windows senza browser incluso (dedotto da Edge). PlayReady sul runtime Evergreen (da segnalazioni, non sul Fixed). **Niente Widevine** (#4828 è una richiesta aperta) | 0 MB su Windows 10/11. Codec e DRM non documentati da Microsoft. Tauri usa tre motori diversi (WebView2, WKWebView, WebKitGTK), quindi tre comportamenti diversi |

### Scartate

| Libreria | Motivo |
|---|---|
| libmpv2 (crate Rust `7.0.1`) in una finestra nativa, modello Stremio | La libreria è mantenuta (LGPL-2.1, 07-11-2026) e Stremio la usa su Windows, ma usarla significa scrivere la nostra shell nativa (incorporazione finestra, composizione, IPC) su ogni sistema: vietato dalla regola. Da riaprire solo se la regola viene allentata per un progetto desktop separato |
| tauri-plugin-libmpv (`0.3.2`) | Nessun utente, pre-1.0, solo Windows, nessuna release da 12 mesi |
| tauri-plugin-mpv (`0.5.2`) | Sperimentale, nessuna release da 12 mesi |
| mpv.js | Basato su plugin PPAPI che Electron non ha più |
| node-mpv | Fermo da oltre 4 anni, video in una finestra separata |
| electron-mpv-video (`0.1.1`) | Solo macOS arm64, un solo sviluppatore, nessun utente |
| WebChimera.js (libVLC in Electron) | Abbandonato. Non esiste un binding libVLC mantenuto per Electron o Tauri |

---

## 7. Cosa resta impossibile anche con le librerie

Queste lacune restano anche con tutte le librerie adottate e opzionali. Il pacchetto le dichiara con un codice d'errore (`canPlay()` → `no`) e non prova ad aggirarle.

**Audio**
- **AC-3 / E-AC-3 su Chrome, Firefox ed Electron desktop.** Le librerie (hls.js, Shaka, mpegts.js) passano l'audio a MSE, ma il browser non ha il decoder. Decodificarlo in WASM è vietato. Alternative lecite: una variante AAC del provider, oppure il Cast verso un ricevitore che decodifica AC-3.
- **DTS e TrueHD sul web, in Electron, su Tizen (tutti gli anni) e su Vega in decodifica.** Su webOS dipende dal modello. Su Vega solo passthrough.
- **Passthrough (bitstream) dai browser e da Electron:** l'audio è sempre decodificato in PCM. Su tvOS la sorgente non esce mai in bitstream, neanche con VLCKit.
- **Oggetti Atmos e DTS:X** quando l'audio viene decodificato in PCM (estensione FFmpeg, libVLC, VLCKit): restano solo i canali base.

**Video e HDR**
- **Dolby Vision profilo 7** come DV, ovunque (la conversione P7→P8 è vietata). DV su Firefox e su Tizen. HDR10+ dinamico nei browser.
- **MPEG-2, VC-1, Hi10P e AVI/WMV sul web e in Electron.** Su Android solo con libVLC (opzionale), su Apple solo con VLCKit.
- **MKV su Safari** e MKV via MSE su Chrome. Shaka ha MKV solo nella build sperimentale.
- **AV1 4K software** sui SoC TV (decoder AV1 di Media3 e dav1d non reggono).

**Streaming**
- **TS live con video MPEG-2 o audio MP2** sul web, su webOS, VIDAA e Tizen via MSE (mpegts.js non li supporta). Seek e DVR su TS live continuo.
- **Smooth Streaming con Shaka 5:** solo dash.js (opzionale) o il ramo Shaka 4.16 LTS.
- **RTSP** nei browser, in Electron, su Vega, su webOS e VIDAA.
- **hls.js su Vega** e **mpegts.js su Vega**.

**Sottotitoli**
- **PGS e VobSub sul web, sulle TV web e in Electron** finché libbitsub resta in prova. Su Vega niente PGS né ASS (nessun DOM per i renderer).
- **ASS incorporato in un MKV sul web:** JASSUB e libass-wasm vogliono il file ASS separato. Nessuna libreria lo estrae senza fare demux nel client.
- **ASS su Tizen con AVPlay e su webOS con la pipeline nativa:** i renderer WASM lavorano sopra `<video>`; con AVPlay da verificare. Firmware con Chromium < 85: solo @jellyfin/libass-wasm.

**DRM e rete**
- **DRM con i motori VLC/libVLC e su Linux con VMP.** I contenuti protetti vanno solo sul motore principale (Media3, AVPlayer, Shaka/EME, AVPlay).
- **Widevine in Tauri su Windows** (WebView2 offre solo PlayReady).
- **User-Agent e Referer personalizzati** dal JavaScript della pagina, **CORS** e **mixed content** per ogni libreria MSE. Si risolve solo lato server.

**Funzioni**
- **AirPlay video, segnalazione HDR/DV, "Adatta contenuto" e PiP** quando si usa VLCKit 3.
- **Google Cast su Fire OS** (niente Play Services) e su tvOS (niente SDK).
- **PiP, background, velocità variabile su Vega.**

**Limiti che dipendono da una scelta (non tecnici)**
- **Su Android con react-native-video:** niente estensione FFmpeg e niente libass-android. AC-3/DTS/TrueHD restano legati al decoder del dispositivo o al passthrough, e l'ASS resta con lo stile di base. Si sbloccano solo con un modulo nativo nostro (decisione 1).
- **Probe dei codec a runtime sul nativo:** nessun wrapper li espone. Senza modulo nativo, `canPlay()` sul nativo usa solo la tabella statica e risponde più spesso `maybe`.
- **Desktop di classe mpv** (MKV con codec non web, DTS, TrueHD, PGS, passthrough): non raggiungibile senza la shell nativa vietata.

---

## 8. Decisioni aperte

1. **Modulo nativo minimo sì o no.** La regola preferisce i wrapper, quindi oggi il pacchetto non ha codice nativo suo. Un modulo Expo piccolo sbloccherebbe due cose: (a) i probe dei codec in sola lettura (`MediaCodecList`, `AudioCapabilities`, `AVURLAsset.isPlayableExtendedMIMEType`) e (b) l'aggancio di libass-android e dell'estensione FFmpeg a Media3. Il punto (b) però vuol dire costruire noi il player Media3 su Android, cioè rinunciare a react-native-video su Android. Proposta: rimandare (b), valutare solo (a).
2. **expo-libvlc-player.** È l'unica strada da RN verso libVLC/VLCKit (quindi MKV, DTS, TrueHD, TS live, ASS, PGS su iOS/tvOS), ma ha un solo maintainer. Serve la firma dell'utente. In alternativa: niente motore VLC, e quelle celle restano ❌ su Apple.
3. **Licenza GPL.** Il prebuilt FFmpeg di Jellyfin, NextLib e libmpv sono GPL-3. Se il progetto non è GPL, l'unica estensione FFmpeg possibile è quella ufficiale compilata da noi (LGPL). La ricerca Android considera conforme compilarla con lo script ufficiale. La ricerca RN considera vietato compilare Media3 da sorgente dentro react-native-video. Va deciso se il passo di build è accettabile.
4. **Vega:** accettare in modo esplicito il passo di build "applica le patch Amazon a Shaka", e riconfermare le versioni fissate da Amazon.
5. **DRM su desktop:** serve davvero? Se sì, castLabs ECS più un account EVS per la firma VMP.
6. **Cast:** ricontrollare react-native-google-cast entro il 26-01-2027.
7. **PGS sul web:** fare la prova di libbitsub (sidecar `.sup`), con libpgs come ripiego.
8. **Smooth Streaming:** se serve sul web, attivare dash.js e verificarne il modulo MSS.
9. **Selezione tracce su tvOS:** le doc di react-native-video non elencano tvOS per `selectedAudioTrack`/`selectedTextTrack`, ed expo-video dichiara le API delle tracce solo per Android e iOS. Va provato sul dispositivo.
10. **Aggiornare `MATRIX.md`:** la nota 14 esclude libass-WASM, ma la regola permette i renderer, quindi JASSUB è ammesso. La colonna Desktop descrive mpv, che non si può più spedire. La versione di MobileVLCKit è 3.7.5, non 3.7.0. MPVKit resta escluso.
11. **Parere legale:** LGPL di VLCKit statico sull'App Store, LGPL di libass dentro JASSUB, brevetti Dolby/DTS se si decodifica in software.
