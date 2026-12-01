# Parità con i concorrenti

Aggiornato al 27-11-2026. Confronta i nostri limiti (L1-L23, da [`MATRIX-CON-LIBRERIE.md`](./MATRIX-CON-LIBRERIE.md) e dalla sezione 7 di [`LIBRERIE.md`](./LIBRERIE.md)) con quello che fanno ARVIO, OwnTV, Stremio, i client Jellyfin e altri player nativi (Nuvio, Findroid, Wholphin, Kodi, VLC). Tutti i dati sui concorrenti vengono da verifiche sul loro codice sorgente.

**Regola del progetto.** Solo librerie di terze parti collaudate e mantenute, usate come dice la loro documentazione. Niente patch, niente trucchi, niente conversione dei media nel client scritta da noi. Niente transcoder lato server (neanche locale sul PC dell'utente). Il codice di integrazione che configura librerie ufficiali con API documentate è **proposto** come accettabile, ma l'utente non l'ha ancora confermato.

## Legenda

- ✅ risolto · 🟡 parziale · ❌ no · — non applicabile (nessuna app per quella piattaforma) · 🖥️ solo grazie a un server (anche locale) · ❔ non verificabile (codice chiuso o non clonato).
- **ᵛ** = con il motore VLC opzionale (expo-libvlc-player, in attesa della firma dell'utente).
- **ᴺ** = con un modulo nativo nostro che costruisce il player Media3 (decisione aperta 1b).
- **Noi** = lo stack consigliato oggi, senza le decisioni aperte: react-native-video 6.19.3 (Media3 / AVPlayer), adapter web, Electron stock.
- L23 è diviso in sotto-righe (L23a-g). Il cambio automatico di frequenza (AFR) sta in L5.

## 1. Tabella

| Limite | ARVIO | OwnTV | Stremio | Jellyfin | Altri | Noi |
|---|---|---|---|---|---|---|
| **L1** Android: AC-3/DTS/TrueHD senza decoder | ✅ estensione FFmpeg (prebuilt Jellyfin), modo ON | ✅ libmpv proprio + copia modificata di decoder_ffmpeg | ❔ app chiusa | 🟡 estensione FFmpeg, ma di default transcodifica il server | ✅ Findroid: prebuilt Jellyfin, modo ON | ❌ solo decoder del dispositivo o passthrough (✅ᴺ / ✅ᵛ) |
| **L2** Android: ASS con stile | 🟡 parser SSA base di Media3 | 🟡 libass solo su percorso GL; di solito testo semplice | ❔ | 🟡 libass-android opt-in; di default il server lo "brucia" nel video | ✅ Wholphin: libass-android di default | 🟡 stile base Media3 (✅ᴺ / ✅ᵛ) |
| **L3** Android: DV profilo 7 | 🟡 Media3 stock se lo schermo è DV; altrimenti estrattore Media3 modificato | ❌ | ❔ | 🟡 solo Shield (lista di modelli), altrimenti server | 🟡 conversione P7→P8.1 con libdovi (Wholphin sperimentale, Kodi) | 🟡 Media3 stock: DV solo dove il decoder del dispositivo regge P7 |
| **L4** Android: passthrough HDMI affidabile | 🟡 Media3 + recupero proprio (ForwardingAudioSink) | 🟡 Media3 + sink propri | ❔ solo un'impostazione | ✅ probe AudioCapabilities + override per codec | 🟡 Kodi: motore audio proprio | 🟡 default di Media3 |
| **L5** AFR (cambio frequenza) | ✅ preferredDisplayModeId + Surface.setFrameRate | ✅ preferredDisplayModeId | 🟡 solo l'impostazione (app chiusa) | ✅ Android TV opt-in; tvOS con AVDisplayManager | 🟡 Wholphin sì; Findroid e Nuvio no | 🟡 Media3 di default chiede il cambio solo se "seamless" (da verificare via react-native-video) |
| **L6** iOS/tvOS: MKV, DTS, TrueHD, TS, DASH, ASS, PGS | — | — | 🖥️ server di streaming (dedotto) | ✅ Swiftfin con MPVUI (libmpv, un solo maintainer) | ✅ Nuvio (fork MPVKit), VLC (VLCKit) | ❌ (✅ᵛ con VLCKit) |
| **L7** iOS/tvOS: DRM insieme ai formati VLC | — | — | ❔ | — | ❌ | ❌ |
| **L8** iOS/tvOS: http in chiaro (ATS) | — | — | ❔ | ✅ NSAllowsArbitraryLoads | ✅ Nuvio, stessa chiave | 🟡 chiave non ancora impostata |
| **L9** Web: AC-3/E-AC-3/DTS/TrueHD | 🟡🖥️ conversione WASM nel browser, poi transcodifica del provider o di Jellyfin/Plex | — | 🖥️ transcodifica del server (anche locale) | 🖥️ transcodifica del server | — | ❌ |
| **L10** Web: PGS | ❌ | — | 🖥️❔ tutto il video va al server | 🖥️ libbitsub nel client, ma il server estrae la traccia | — | ❌ (libbitsub in prova) |
| **L11** Web: ASS dentro MKV | 🟡 demuxer EBML proprio, senza stile | — | 🖥️ il server estrae l'ASS e transcodifica il video | 🖥️ il server estrae l'ASS | — | ❌ |
| **L12** Web: MPEG-2 / MP2 nel TS live | ❌ manda l'utente all'app Android o a VLC | — | 🖥️ transcodifica | 🖥️ transcodifica | — | ❌ |
| **L13** Web: CORS | 🖥️ relay Cloudflare Worker | — | 🖥️ proxy del server | 🖥️ il server fa da proxy | — | ❌ |
| **L14** Web: http da pagina https | 🖥️ relay https | — | 🖥️ server locale su 127.0.0.1 | 🖥️ server dell'utente | — | ❌ |
| **L15** Web: passthrough | ❌ | — | ❌ | ❌ | — | ❌ |
| **L16** Tizen: DTS/TrueHD | — | — | ❌ | 🖥️ transcodifica audio | — | ❌ |
| **L17** Tizen/webOS/VIDAA: ASS/PGS | — | — | 🟡 renderer ASS su canvas scritto da loro, solo file esterni; niente PGS | 🖥️ libass-wasm + libbitsub, ma le tracce incorporate le estrae il server | ❔ Kodi webOS non verificato | 🟡 JASSUB / libass-wasm per ASS esterno; PGS ❌ |
| **L18** webOS: DTS secondo l'anno | — | — | 🟡 rileva con la chiave luna `tv.model.edidType` | 🖥️ tabella per anno + transcodifica | ❔ | 🟡 tabella statica |
| **L19** VIDAA: app https e stream http | — | — | ❔ (server se configurato) | 🖥️ | — | 🟡 dipende dal modello |
| **L20** Desktop senza mpv/libVLC | — | — | ✅ shell nativa propria con libmpv + server Node locale | — (Jellyfin Media Player non analizzato) | ✅ Kodi e VLC sono app native | ❌ Electron = lacune di Chrome |
| **L21** Vega: DTS solo passthrough | — | — | — | — | — | ❌ |
| **L22** Dolby Vision P7 ovunque | 🟡 come L3; sul web estrazione dello strato base con codice proprio | ❌ | ❌ | 🟡 su TV dichiara P7 come HDR10 (strato base); altrimenti server | 🟡 conversione libdovi | 🟡 solo Android con decoder DV7 |
| **L23a** Ritardo audio | 🟡 Android con renderer proprio; web no | ✅ mpv + AudioSink proprio su Exo | ❌ solo un campo salvato | 🟡 solo Swiftfin (mpv) | ✅ Nuvio (wrapper proprio), Kodi, VLC | ❌ (✅ᵛ) |
| **L23b** Ritardo sottotitoli | ✅ renderer proprio + riflessione (Android); per titolo (web) | ✅ mpv; Exo solo file esterni (copia spostata) | ✅ web (codice proprio), shell mpv | ✅ web (slider), Swiftfin mpv; Android TV no | 🟡 Nuvio sì; Wholphin solo con mpv | ❌ (✅ᵛ) |
| **L23c** Ricerca OpenSubtitles | ✅ addon | ✅ via Worker proprio che nasconde la chiave | 🖥️ hash calcolato dal server | 🖥️ plugin del server | ❔ | ❌ |
| **L23d** Chromecast / AirPlay | ✅ Cast SDK (Android); Remote Playback + AirPlay (web) | ❌ | 🖥️ il cast passa sempre dalla transcodifica | 🟡 Swiftfin Cast + AirPlay; web serve il server | ❔ Findroid: solo pianificato | 🟡 librerie scelte, non ancora attive |
| **L23e** DVR live / timeshift / catch-up | 🟡 catch-up e timeshift del provider; niente buffer DVR | 🟡 Xtream `/timeshift/` + `catchup-source` M3U | ❌ | 🖥️ registrazioni sul server; niente timeshift | 🖥️ Wholphin via server Jellyfin | 🟡 finestra DVR di HLS/DASH; niente catch-up |
| **L23f** Cambio tracce audio/sottotitoli | ✅ TrackSelectionOverride | ✅ entrambi i motori | 🟡🖥️ HTML5: 2+ tracce audio → transcodifica | ✅ | ✅ | ✅ (tvOS da verificare) |
| **L23g** Header / User-Agent / Referer IPTV | 🟡 Android ✅; web 🖥️ | ✅ OkHttp + mpv | 🖥️ proxy del server | 🖥️ il server fa da proxy | ✅ Media3 OkHttp, mpv | 🟡 Android ✅; iOS solo UA e cookie documentati; web ❌ |

## 2. Dove qualcuno è più avanti, e come arrivare in pari

Per ogni limite: come fanno loro, poi la nostra strada. Le strade sono di tre tipi:
- **(a)** libreria collaudata già pronta;
- **(b)** serve codice di integrazione con API ufficiali (richiede la decisione "codice di integrazione consentito");
- **(c)** serve codice proprio, una patch o un server → fuori regola.

### L1 Android: AC-3 / DTS / TrueHD senza decoder

**Come fanno.** ARVIO e Findroid usano il prebuilt Jellyfin `org.jellyfin.media3:media3-ffmpeg-decoder:1.9.0+1` con `DefaultRenderersFactory.setExtensionRendererMode(EXTENSION_RENDERER_MODE_ON)`. MediaCodec resta il primo, FFmpeg è solo il ripiego (ARVIO `AiSubtitleRenderersFactory.kt:107-150`, Findroid `PlayerViewModel.kt:135-141`). OwnTV ha una copia modificata del modulo (fuori regola).

**Strada per noi.**
- (a) Motore VLC (libVLC 3.7.8) tramite expo-libvlc-player: decodifica DTS/TrueHD senza codice nostro. Serve la firma dell'utente (decisione 2).
- (b) Costruire noi il player Media3 su Android (modulo Expo) e attivare l'estensione con l'API documentata, come Findroid. Sono poche righe di configurazione, ma vuol dire **lasciare react-native-video su Android** e rifare vista, eventi, DRM, header, tracce e MediaSession. Stima 2-4 settimane. Licenza: il prebuilt Jellyfin è GPL-3; la build ufficiale LGPL va compilata nella nostra CI (decisione 3).

### L2 Android: ASS con stile

**Come fanno.** Wholphin (di default) e Jellyfin (opt-in) usano libass-android `ass-media 0.5.1`: `AssRenderersFactory`, `withAssMkvSupport`, `AssSubtitleParserFactory`, `AssSubtitleView` (Wholphin `PlayerFactory.kt:139-161`, jellyfin-androidtv `ExoPlayerBackend.kt:92-110`).

**Strada per noi.** (b) Stesso modulo Media3 nostro di L1: una volta che il player è nostro, l'aggancio è circa mezza giornata. In alternativa (a) libVLC ᵛ.

### L3 e L22: Dolby Vision profilo 7

**Come fanno.**
- ARVIO passa P7 a Media3 stock quando lo schermo è DV: sui dispositivi con decoder DV7 (per esempio Shield) va come DV. **Questo lo abbiamo già** con Media3 via react-native-video.
- Sugli schermi non DV ARVIO usa un `MatroskaExtractor` copiato e modificato (patch). Wholphin e Kodi convertono P7→P8.1 con libdovi. Sono patch o conversioni del bitstream: (c).
- Jellyfin, sulle TV web (Tizen 3+, webOS, VIDAA), dichiara P7 come "HDR10 con strato base" (`DOVIWithEL` nel profilo, `browserDeviceProfile.js:1236-1292`): il decoder della TV ignora l'enhancement layer e mostra l'HDR10.

**Strada per noi.**
- (b) Solo dati: in `canPlay()` rispondere `maybe` (come HDR10) per P7 su Tizen, webOS e VIDAA. Poche ore, da provare sui dispositivi.
- (b) Probe in sola lettura di `MediaCodecList` (profilo DV7) per dire `yes` su Android solo dove c'è il decoder (decisione 1a). 1-2 giorni.
- (c) Strip o conversione su schermi non DV: fuori regola. Costo: fork di un estrattore Media3 da tenere allineato a ogni release, oppure libdovi nel percorso dei dati.

### L4 Android: passthrough affidabile

**Come fanno.** Jellyfin interroga `AudioCapabilities.isPassthroughPlaybackSupported` per ogni codec e offre un override AUTO/ON/OFF (`audioPassthrough.kt:13-33`). ARVIO aggiunge un recupero con `ForwardingAudioSink`: se il passthrough fallisce, ripete in PCM.

**Strada per noi.**
- (b) Il probe `AudioCapabilities` sta nel modulo di sola lettura (decisione 1a), 1 giorno. Serve a `canPlay()`.
- (b) L'override per codec e il recupero richiedono il player Media3 nostro (1b). Il recupero di ARVIO è codice proprio su classi documentate: al limite della regola.

### L5 AFR (cambio frequenza dello schermo)

**Come fanno.** ARVIO, OwnTV, Wholphin e Jellyfin impostano `WindowManager.LayoutParams.preferredDisplayModeId` sull'Activity (API Android documentata). ARVIO ripiega su `Surface.setFrameRate`. Swiftfin su tvOS usa `AVDisplayManager.preferredDisplayCriteria`.

**Strada per noi.** (b) Un piccolo modulo Expo che cambia la modalità dello schermo. **Non serve possedere il player**: basta la finestra dell'Activity, quindi funziona accanto a react-native-video. Su tvOS lo stesso modulo imposta `preferredDisplayCriteria` (prima verificare se AVPlayerViewController lo fa già da solo). Serve il frame rate del video: react-native-video non sembra esporlo (da verificare), quindi va preso dai metadati del catalogo. Stima 2-4 giorni più test sulle TV.

### L6 iOS/tvOS: MKV, DTS, TrueHD, TS live, DASH, ASS, PGS

**Come fanno.** Nuvio usa un fork di MPVKit, Swiftfin usa MPVUI (libmpv, un solo maintainer, scartata), VLC usa VLCKit. Stremio passa dal server di streaming.

**Strada per noi.** (a) VLCKit 3 (MobileVLCKit 3.7.5 / TVVLCKit 3.7.4) tramite expo-libvlc-player, come motore di ripiego. Serve la firma dell'utente (decisione 2) e un parere legale sulla LGPL. Stima 4-6 giorni per il cambio motore in `@monktv/player`.

### L8 iOS/tvOS: http in chiaro

**Come fanno.** Swiftfin e Nuvio impostano `NSAllowsArbitraryLoads = true` in Info.plist.

**Strada per noi.** (a) Chiave di configurazione documentata, tramite il config plugin Expo (`ios.infoPlist`). Circa 2 ore. App Review può chiedere una giustificazione: valutare prima `NSAllowsArbitraryLoadsForMedia` (solo AVFoundation; per tvOS non è elencata nei metadati Apple).

### L9-L14 Web: codec, sottotitoli incorporati, CORS, mixed content

**Come fanno.** Tutti con un server o con conversione nel client:
- ARVIO converte nel browser con mediabunny (WASM AC-3/DTS → AAC) e, se fallisce, chiede la transcodifica al provider debrid o al Jellyfin/Plex dell'utente. Per CORS e mixed content usa un relay Cloudflare Worker.
- Stremio manda tutto al suo server di streaming, che di default gira **in locale sul PC dell'utente** (`http://127.0.0.1:11470`): probe, transcodifica HLS, estrazione ASS, proxy con header.
- Jellyfin si appoggia al server dell'utente per transcodifica, estrazione delle tracce e proxy.

**Strada per noi.** (c) fuori regola. Costi: la conversione WASM è proprio la pipeline vietata; un relay o un transcoder è un server da gestire (o da far installare all'utente), e l'utente non lo vuole. Cose lecite che possiamo copiare:
- (b) ARVIO riconosce MPEG-2 e manda l'utente all'app Android o a VLC. Lo stesso in `canPlay()`: codice d'errore + suggerimento dell'app nativa. Poche ore.
- (a) PGS da file `.sup` esterno con libbitsub (in prova, la stessa libreria del client Jellyfin). 1-2 giorni di prova. Il PGS incorporato nel MKV resta impossibile senza demux.
- Varianti AAC del provider, oppure il Cast verso un ricevitore che decodifica AC-3.

### L16-L19 TV web

**Come fanno.** Jellyfin risolve DTS, TrueHD e i sottotitoli incorporati con il server. Stremio disegna l'ASS con un renderer su canvas scritto da loro (2.177 righe). Per DTS su webOS, Stremio legge `tv.model.edidType` dal servizio luna; Jellyfin usa una tabella per anno (niente DTS su webOS 5.0-22).

**Strada per noi.**
- (b) Copiare la **tabella per anno** di Jellyfin come dato in `canPlay()` (L18). Poche ore.
- La chiave luna `tv.model.edidType` non è un'API pubblicata: va usata solo se l'utente la accetta.
- ASS esterno: siamo già in pari con JASSUB / libass-wasm, che sono librerie (Stremio usa codice proprio).
- PGS esterno: libbitsub in prova, come sopra.
- (c) Tracce incorporate e transcodifica audio: solo server.

### L20 Desktop

**Come fanno.** Stremio ha una shell nativa in Rust (WebView2 + libmpv2) e avvia comunque il suo server Node locale. Kodi e VLC sono app native complete.

**Strada per noi.** (c) La shell nativa è vietata. Costo: incorporazione della finestra, composizione e IPC su tre sistemi, più la manutenzione. Possibile ripiego (b): da Electron, aprire lo stream nel VLC o mpv già installato dall'utente come **player esterno** (API Node documentate). 1-2 giorni; va deciso con l'utente perché porta fuori dalla nostra interfaccia.

### L23a Ritardo audio

**Come fanno.** OwnTV usa `audio-delay` di mpv e, su Exo, un `ForwardingAudioSink` proprio che sposta l'orologio. ARVIO usa un renderer proprio. Nuvio un MediaSource proprio. Kodi e VLC lo hanno nativo.

**Strada per noi.**
- (a) Motore VLC ᵛ: expo-libvlc-player espone i ritardi.
- (b)/(c) Su Media3 serve il player nostro (1b) più un `ForwardingAudioSink` scritto da noi: classi documentate, ma logica nostra nel percorso audio. Al limite della regola.
- AVPlayer e il web non hanno un'API pulita: lì resta ❌.

### L23b Ritardo sottotitoli

**Come fanno.** Codice proprio quasi ovunque. ARVIO legge anche il buffer interno di ExoPlayer con la riflessione (vietato). OwnTV riscrive i tempi del file esterno. Stremio e Jellyfin web spostano i cue nel loro renderer.

**Strada per noi.**
- Web (b): JASSUB ha l'opzione documentata `timeOffset` per l'ASS. Per WebVTT basta spostare `startTime`/`endTime` dei cue con l'API `TextTrack` del browser. Circa 1 giorno.
- Nativo (b): disegnare noi i sottotitoli esterni (SRT/VTT) in un overlay React Native, con una libreria di parsing mantenuta e il tempo da `onProgress`. Effetto collaterale utile: evita il limite di react-native-video per cui i `textTracks` esterni non vanno con HLS su iOS e spengono AirPlay. 2-3 giorni.
- Sottotitoli incorporati: solo con il motore VLC ᵛ.

### L23c Ricerca OpenSubtitles

**Come fanno.** ARVIO con un addon. OwnTV con un proprio Worker che aggiunge la chiave API. Stremio e Jellyfin passano dal server.

**Strada per noi.** (b) Client dell'API REST ufficiale di OpenSubtitles nell'app: è una chiamata HTTP, non tocca i media. 1-2 giorni. Da decidere: chiave API dentro l'app oppure un piccolo proxy per nasconderla (un proxy non è un transcoder, ma è pur sempre un server). Su web va verificato il CORS dell'API.

### L23d Chromecast / AirPlay

**Come fanno.** ARVIO usa il Cast SDK su Android e, sul web, Remote Playback e il picker AirPlay di Safari. Swiftfin usa google-cast-ios-sdk 4.8.6 e AirPlay. Stremio transcodifica sempre col server prima del cast.

**Strada per noi.** (a) Le librerie sono già scelte: react-native-google-cast (Android, iOS), Cast Web Sender, Remote Playback API, AirPlay con `allowsExternalPlayback`. Bisogna solo attivarle e collegarle a `@monktv/player`. 3-5 giorni. Limite onesto: senza transcodifica il Chromecast riceve solo formati che sa leggere.

### L23e DVR live / timeshift / catch-up

**Come fanno.** ARVIO e OwnTV costruiscono gli URL di archivio del provider: Xtream `/timeshift/` e il modello `catchup-source` delle liste M3U (OwnTV `CatchupUrl.kt`, ARVIO `CatchupSeekTarget.kt`). Nessuno ha un buffer DVR locale.

**Strada per noi.** (b) Costruire gli stessi URL nello strato dati dell'app. Nessun media toccato, solo URL. 2-3 giorni. La finestra DVR di HLS/DASH l'abbiamo già dai player.

### L23g Header / User-Agent / Referer

**Come fanno.** Su Android tutti con `OkHttpDataSource.Factory` (header, UA). Sul web tutti con un server o un relay.

**Strada per noi.** Android: già in pari (`source.headers` di react-native-video). iOS: Apple documenta solo UA e cookie; nessun concorrente iOS fa meglio senza mpv. Web: (c), solo server. In Electron resta `session.webRequest` (API documentata, già in `MATRIX-CON-LIBRERIE.md` nota ᴷ).

## 3. Per stare in pari

Ordine per priorità. "Decisione" = serve il via libera a "codice di integrazione consentito" (o un'altra decisione aperta di `LIBRERIE.md` §8).

| # | Priorità | Cosa | Limiti | Sforzo | Decisione |
|---|---|---|---|---|---|
| 1 | P0 | Chiave ATS in Info.plist via config plugin | L8 | 2 ore | No (configurazione documentata) |
| 2 | P0 | Dati in `canPlay()`: tabella DTS per anno su webOS, P7 come HDR10 su Tizen/webOS/VIDAA, messaggio "apri nell'app nativa" per MPEG-2 sul web | L12, L18, L22 | 0,5-1 giorno | No (solo dati della tabella) |
| 3 | P0 | Verificare sul dispositivo la selezione tracce su tvOS e la strategia AFR di Media3 dentro react-native-video | L5, L23f | 0,5 giorno | No |
| 4 | P0 | Ritardo sottotitoli sul web (`timeOffset` di JASSUB, spostamento cue WebVTT) | L23b | 1 giorno | Sì (piccolo) |
| 5 | P1 | Attivare Cast e AirPlay con le librerie già scelte | L23d | 3-5 giorni | No (librerie opzionali) |
| 6 | P1 | URL di catch-up e timeshift (Xtream, M3U `catchup-source`) | L23e | 2-3 giorni | No (logica dell'app) |
| 7 | P1 | Modulo nativo AFR (Android `preferredDisplayModeId`, tvOS `preferredDisplayCriteria`) | L5 | 2-4 giorni + test TV | Sì (modulo nativo, decisione 1) |
| 8 | P1 | Motore VLC via expo-libvlc-player (iOS/tvOS formati; Android DTS/TrueHD/ASS; ritardi) | L1, L2, L6, L23a, L23b | 4-6 giorni | Sì: firma dell'utente (decisione 2) + parere LGPL |
| 9 | P1 | Overlay nativo per sottotitoli esterni con ritardo | L23b | 2-3 giorni | Sì |
| 10 | P1 | Client OpenSubtitles (API REST) | L23c | 1-2 giorni | No, ma va decisa la gestione della chiave API |
| 11 | P1 | Prova di libbitsub per `.sup` esterni | L10, L17 | 1-2 giorni | No (già "in prova", decisione 7) |
| 12 | P2 | Modulo di probe in sola lettura (`MediaCodecList` DV7, `AudioCapabilities`) | L3, L4, L22 | 1-2 giorni | Sì (decisione 1a) |
| 13 | P2 | Player Media3 nostro su Android: estensione FFmpeg, libass-android, override passthrough, eventuale ritardo audio | L1, L2, L4, L23a | 2-4 settimane | Sì (decisione 1b) + licenza (decisione 3) |
| 14 | P2 | Desktop: aprire lo stream nel VLC/mpv installato (player esterno) | L20 | 1-2 giorni | Sì + scelta di prodotto |

**Da non copiare (fuori regola):** conversione WASM nel browser (ARVIO/mediabunny), relay e transcodifica lato server (ARVIO, Stremio anche in locale, Jellyfin), estrattore Media3 modificato e conversione libdovi per DV P7 (ARVIO, Wholphin, Kodi), lettura degli interni di ExoPlayer con la riflessione (ARVIO), librerie forkate (Nuvio, Stremio hls.js e libass-wasm), demuxer EBML proprio (ARVIO), renderer ASS su canvas proprio (Stremio), shell nativa con libmpv (Stremio desktop).

## 4. Limiti dove siamo già in pari

**Nessun concorrente li risolve:**
- **L7** DRM insieme ai formati VLC su iOS/tvOS.
- **L15** passthrough dal browser.
- **L21** DTS in decodifica su Vega (nessun concorrente ha un'app Vega).
- **L22** Dolby Vision P7 riprodotto come DV su dispositivi senza decoder DV7. Chi fa qualcosa converte o toglie l'enhancement layer.
- Oggetti Atmos e DTS:X quando l'audio è decodificato in PCM.

**Nessuno li risolve senza server, conversione nel client o codice proprio** (per la nostra regola valgono come "in pari"):
- **L9** AC-3/DTS/TrueHD nel browser. TrueHD non ha un decoder nel client da nessuna parte.
- **L10** e **L11** PGS e ASS incorporati in un MKV sul web.
- **L12** MPEG-2 / MP2 nel TS live sul web.
- **L13**, **L14**, **L19** CORS e mixed content.
- **L16** DTS/TrueHD su Tizen.
- **L23g** header personalizzati sul web.
