# @monktv/player: motori, librerie, selezione, struttura del pacchetto

Aggiornato al 27-11-2026, dopo la verifica delle librerie ([`../docs/capabilities/LIBRERIE.md`](../docs/capabilities/LIBRERIE.md)). Effetto sulle celle: [`../docs/capabilities/MATRIX-CON-LIBRERIE.md`](../docs/capabilities/MATRIX-CON-LIBRERIE.md). Tipi: `api.ts` in questa cartella.

**Regola.** Ogni motore è un player esistente e mantenuto, usato nel modo documentato. Non scriviamo transcodificatori, remuxer o decoder, e non modifichiamo nessuna libreria. I wrapper sottili sopra i player di piattaforma sono preferiti al codice nativo nostro. Quando nessun motore disponibile può riprodurre una sorgente, `canPlay()` risponde `no` con motivi tipizzati e `load()` fallisce con gli stessi motivi. La conversione di contenitore fatta dentro una libreria (hls.js, mpegts.js e Shaka trasformano il TS in fMP4) è comportamento documentato della libreria ed è ammessa.

Le voci marcate *(verificare)* non sono state riscontrate sulla documentazione in questo giro.

## 0. Decisione: su cosa costruiamo il pacchetto

### Nativo (Android, Android TV, Fire OS, iOS, iPadOS, tvOS): react-native-video 6.19.3

Il pacchetto **non** ha un suo modulo nativo di riproduzione. Il ponte verso Media3 (Android) e AVPlayer (Apple) è **react-native-video 6.19.3**, usato tramite le sue prop, i suoi flag gradle e il suo config plugin.

Perché react-native-video:
- **La regola preferisce i wrapper.** Un modulo Expo nostro dovrebbe ospitare Media3 e AVPlayer, gestire superfici, DRM, sessione media e PiP: esattamente ciò che react-native-video fa già ed è collaudato (664k download a settimana, 7,8k stelle, tracker attivo, fork pubblico di Discord, supporto commerciale).
- **Copre più celle degli altri wrapper:** DRM Widevine/PlayReady/ClearKey e FairPlay, header della sorgente, sottotitoli esterni SRT/TTML/VTT, selezione tracce per lingua/titolo/indice, background e notifica, PiP, IMA (flag `RNVideo_useExoplayerIMA`), RTSP (flag `RNVideo_useExoplayerRtsp`), Smooth Streaming.
- **Media3 allineato ai peer:** la versione di default è 1.8.0, ma si porta a 1.11.1 (quella di jellyfin-androidtv, Findroid, Wholphin) con `rootProject.ext.media3Version`, che è documentato.
- **tvOS** funziona con react-native-tvos.

Perché non le alternative:
- **expo-video 58.0.14** (opzionale): ottimo e molto usato, ma non accetta sottotitoli esterni, non ha pubblicità né RTSP, e le API delle tracce sono documentate solo per Android e iOS, non per tvOS. Resta un'alternativa per app semplici solo-Expo. Non si usano tutti e due.
- **react-native-video v7** (in prova): beta; la selezione della traccia audio sul nativo non è documentata; niente RTSP. Si riconsidera alla 7.0 stabile.
- **Modulo Expo nostro** (il design precedente): più codice nativo da mantenere, contro la preferenza della regola.

Cosa costa questa scelta (limiti documentati che accettiamo):
1. **Niente estensione FFmpeg di Media3.** react-native-video non ha un flag. L'unica strada (`RNVideo_buildFromMedia3Source`) è compilare Media3 da sorgente noi: esclusa. Su Android AC-3/E-AC-3/DTS dipendono dal decoder del dispositivo o dal passthrough, TrueHD solo dal passthrough.
2. **Niente libass-android.** Va agganciata avvolgendo il `RenderersFactory` di Media3. L'ASS su Media3 resta con lo stile di base.
3. **Niente probe dei codec a runtime sul nativo.** Nessun wrapper li espone. `canPlay()` sul nativo usa la tabella statica e risponde `maybe` dove la cella è `device`.
4. **iOS:** i `textTracks` esterni non funzionano con HLS e disattivano AirPlay (documentato da react-native-video).
5. **tvOS:** le doc di `selectedAudioTrack` / `selectedTextTrack` elencano Android, iOS e visionOS, non tvOS. Da provare sul dispositivo.
6. **iOS header:** react-native-video passa `source.headers` ad AVPlayer, ma Apple documenta solo User-Agent (iOS/tvOS 16+) e cookie. Header arbitrari su iOS: comportamento del wrapper, non garantito da Apple *(verificare)*.

### Motore VLC (opzionale): expo-libvlc-player 58.0.25, in prova

libVLC (Android) e VLCKit (Apple) aprono ciò che Media3 e AVPlayer rifiutano. Da React Native l'unico wrapper mantenuto con target TV e config plugin è **expo-libvlc-player**: è un componente separato, scelto in TypeScript. Ha un solo maintainer e nessuna app nota in produzione, quindi **serve la firma esplicita dell'utente** prima di adottarlo. react-native-vlc-media-player è scartato: fissa VLCKit 3.5.1 e cambiarlo vorrebbe dire un fork. Se la firma non arriva, il motore VLC non c'è e `canPlay()` lo dice (`ENGINE_NOT_INSTALLED`, `alternative: 'vlckit'`).

### Vega OS

Adapter TypeScript puro su **@amazon-devices/react-native-w3cmedia 2.3.5** (URL mode per i file) e **Shaka con le patch Amazon** (modalità MSE/EME per HLS, DASH, Smooth e DRM). Le patch sono di Amazon, applicate come Amazon documenta, sulle versioni fissate da Amazon. Serve il via libera esplicito dell'utente a questo passo di build. hls.js, dash.js e mpegts.js su Vega sono esclusi.

### Web, TV web, Electron

Adapter TypeScript sopra le librerie: `<video>`, hls.js, Shaka, mpegts.js, dash.js (opzionale), AVPlay su Tizen. Renderer di sottotitoli in overlay: JASSUB, @jellyfin/libass-wasm, imsc, libbitsub (in prova).

### Desktop

**Electron stock** con gli stessi adapter web. castLabs ECS al posto di Electron solo se serve Widevine. libmpv in Electron/Tauri è scartato: richiederebbe una shell nativa nostra.

### Decisione aperta: modulo nativo minimo

Un piccolo modulo Expo nostro avrebbe due usi possibili:
- **(a) Probe in sola lettura:** `MediaCodecList`, `AudioCapabilities`, `MediaDrm` su Android; `AVURLAsset.isPlayableExtendedMIMEType`, `AVPlayer.availableHDRModes` su Apple. Chiama solo API di piattaforma, non tocca la riproduzione. Renderebbe `canPlay()` preciso sul nativo.
- **(b) Estensioni Media3** (FFmpeg, libass-android, decoder AV1): richiede di costruire noi il player Media3 su Android, cioè lasciare react-native-video su Android.

Proposta: non fare (b) finché AC-3/DTS sui telefoni e l'ASS su Android non diventano requisiti. Valutare (a). Entrambe richiedono il via libera dell'utente, perché sono codice nativo nostro.

## 1. Motori e librerie per piattaforma

| Piattaforma | Motore predefinito | Motori opzionali | Librerie di supporto | Ponte |
|---|---|---|---|---|
| Android, Android TV, Google TV | **Media3 ExoPlayer 1.11.1** (hls, dash, smoothstreaming; rtsp e IMA con i flag gradle) | **libVLC 3.7.8** via expo-libvlc-player (in prova) | Cast: react-native-google-cast (opzionale). Focus TV: react-native-tvos | react-native-video 6.19.3 |
| Fire OS 7/8 | Media3 (come sopra) | libVLC | Niente Cast (nessun Play Services) | react-native-video |
| iOS, iPadOS | **AVPlayer** / AVKit (FairPlay, PiP, AirPlay) | **MobileVLCKit 3.7.5** via expo-libvlc-player (in prova) | Google Cast iOS SDK 4.8.6 via react-native-google-cast (opzionale). AirPlay con `allowsExternalPlayback` | react-native-video |
| tvOS | AVPlayer (AVPlayerViewController per l'interfaccia TV) | **TVVLCKit 3.7.4** via expo-libvlc-player (prebuild `EXPO_TV=1`) | react-native-tvos 0.88.1-0 | react-native-video + react-native-tvos |
| Vega OS | **Vega Media Player** (`@amazon-devices/react-native-w3cmedia` 2.3.5), URL mode | **Shaka con patch Amazon** in modalità MSE/EME per HLS/DASH/Smooth/DRM | | Adapter TS puro (Vega non esegue moduli Expo) |
| Chrome/Edge, Firefox | `<video>` / hls.js 1.7.4 / Shaka 5.3.6 / mpegts.js 1.8.2 secondo il tipo di sorgente (§3) | dash.js 5.3.0 (DASH alternativo, Smooth Streaming) | JASSUB 2.5.38 (ASS), imsc 1.1.x (TTML con stile), libbitsub (PGS, in prova). Cast: Cast Web Sender (Chromium). Remote Playback API | Adapter TS |
| Safari macOS, iOS WebKit | `<video>` con HLS nativo; Shaka per DASH e FairPlay (MSE, o ManagedMediaSource su iPhone 17.1+) | hls.js (usa MMS su iPhone), dash.js | JASSUB (Safari 17+). AirPlay con Remote Playback API | Adapter TS |
| Tizen (Samsung) | **AVPlay** (`webapis.avplay`): file, HLS, DASH, Smooth, PlayReady/Widevine, niente limite FHD di MSE | `<video>` + Shaka / hls.js / mpegts.js (MSE limitato a FHD per H.264) | @types/tizen-tv-webapis 2.0.9. JASSUB (Chromium 85+) o @jellyfin/libass-wasm sopra `<video>`; con AVPlay *(verificare)* | Adapter TS |
| webOS (LG) | `<video>` sulla pipeline nativa webOS (MKV/HEVC/AC-3/E-AC-3, HLS nativo) | hls.js (PDT, DATERANGE, velocità ≠ 1), Shaka (DASH, DRM EME; "community-supported"), mpegts.js (TS live) | webOSTV.js (`deviceInfo`, luna). JASSUB / @jellyfin/libass-wasm | Adapter TS |
| VIDAA | `<video>` + Shaka (profilo `hisense`) / hls.js | mpegts.js | @jellyfin/libass-wasm | Adapter TS |
| Electron (Windows, macOS, Linux) | Come Chrome: `<video>` / hls.js / Shaka / mpegts.js | **castLabs ECS** al posto di Electron stock per Widevine (Windows/macOS) | JASSUB | Adapter TS |
| Tauri (se scelto) | Webview di sistema: WebView2 = riga Chrome (PlayReady, niente Widevine), WKWebView = riga Safari, WebKitGTK = `<video>` con GStreamer | | | Adapter TS |

Note:
- **Estensioni Media3 (FFmpeg, libass-android, AV1):** non raggiungibili con react-native-video. Valgono solo se si sceglie l'opzione (b) del modulo nativo. Le due fonti possibili per FFmpeg: build ufficiale con lo script documentato (LGPL, da rifare a ogni versione Media3) o prebuilt Jellyfin `org.jellyfin.media3:media3-ffmpeg-decoder:1.9.0+1` (GPL-3).
- **libVLC / VLCKit sono motori opt-in** (flag del config plugin), per dimensione (~20-40 MB) e obblighi LGPL. Se non sono installati, `canPlay()` risponde `no` con `alternative: 'vlckit'` e codice `ENGINE_NOT_INSTALLED` dove avrebbero aiutato.
- **Ripiego tra motori:** avviene prima del load, tramite `canPlay()` e l'ordine dei motori. Riprovare con il motore successivo dopo un errore `UNSUPPORTED_*` a runtime avviene solo con `engineFallback: true`, e una volta sola.
- **Sottotitoli esterni:** react-native-video `textTracks` (SRT, TTML, VTT; non con HLS su iOS, disattiva AirPlay), expo-libvlc-player `slaves`, Shaka `addTextTrackAsync` (VTT, SRT, TTML, SSA senza stile), AVPlay `setExternalSubtitlePath` (solo percorsi locali). Sul web l'ASS esterno va a JASSUB, non a Shaka. `<video><track>` accetta solo WebVTT. Negli altri casi: `UNSUPPORTED_SUBTITLE_FORMAT` con `alternative`.
- **Smooth Streaming sul web:** Shaka 5 lo ha tolto. Solo dash.js (opzionale, modulo MSS da verificare).

## 2. Come ogni adapter mappa l'interfaccia

react-native-video nella v6 è un componente, non un oggetto player. L'adapter `NativeEngine` tiene lo stato in TS, lo traduce in prop del `<Video>` e usa il `ref` per i comandi (`seek`, `presentFullscreenPlayer`, `enterPictureInPicture`). In alcune versioni 6.x parte delle prop (`drm`, `textTracks`) è stata spostata dentro `source`: va verificato sulla 6.19.3 *(verificare)*.

| Interfaccia | react-native-video (Media3 / AVPlayer) | expo-libvlc-player (libVLC / VLCKit) | `<video>` | hls.js | Shaka | mpegts.js | AVPlay | Vega w3cmedia |
|---|---|---|---|---|---|---|---|---|
| load | `source={{ uri, headers }}` sul `<Video>` | `source` del componente *(verificare nome)* | `src=` | `loadSource` + `attachMedia` | `attach` + `load` | `createPlayer` + `attachMediaElement` + `load` | `open` + `prepareAsync` | `src=` (URL mode) o Shaka (MSE) |
| header / UA | `source.headers` (Android; su iOS non garantito da Apple) | Solo opzioni VLC: `:http-user-agent`, `:http-referrer`; niente header arbitrari | nessuno | `xhrSetup` / `fetchSetup` (mai UA) | `networkingEngine.registerRequestFilter` (mai UA) | `config.headers` | `setStreamingProperty('USER_AGENT')`, `COOKIE` | Solo in modalità MSE, request filter di Shaka |
| tracce | `onAudioTracks` / `onTextTracks` / `onVideoTracks` + `selectedAudioTrack` / `selectedTextTrack` / `selectedVideoTrack` (tipo `language`, `title`, `index`; tvOS non elencato nelle doc) | `tracks` (audio, video, sottotitoli) | `audioTracks` / `textTracks` dove esistono | `levels` / `audioTracks` / `subtitleTracks` | `getVariantTracks` / `selectVariantTrack` / `selectAudioLanguage` / `selectTextTrack` | n/d (un solo programma) | `getTotalTrackInfo` / `setSelectTrack` | Shaka |
| DRM | `drm`: `type` (WIDEVINE, PLAYREADY, CLEARKEY su Android; FAIRPLAY su iOS), `licenseServer`, `headers`, `certificateUrl`, `getLicense` | nessuno (`DRM_UNSUPPORTED_KEY_SYSTEM`) | EME tramite la libreria | EME (`emeEnabled`, `drmSystems`), solo segmenti fMP4 | `drm.servers` / `advanced` | nessuno | `setDrm('PLAYREADY' \| 'WIDEVINE_CDM', ...)` | Shaka EME (non in URL mode) |
| sottotitoli esterni | `textTracks` (SRT, TTML, VTT) | `slaves` | `<track>` (solo WebVTT) | `subtitleTracks` del manifest | `addTextTrackAsync` | n/d | `setExternalSubtitlePath` (locale) | Shaka |
| ASS con stile | Media3: stile base. AVPlayer: no | libass | JASSUB in overlay | JASSUB in overlay | JASSUB in overlay | JASSUB in overlay | JASSUB / libass-wasm *(verificare con AVPlay)* | no |
| errori | `onError` → oggetto `error` (codice Media3 su Android, dominio/codice AVFoundation su iOS) *(verificare i campi)* | evento di errore (poco dettaglio da libVLC) | `MediaError.code` | `ErrorTypes` / `ErrorDetails` | `shaka.util.Error.code` | `ErrorTypes` / `ErrorDetails` | stringa `onerror` | `MediaError` / errori Shaka |
| PiP, background | `enterPictureInPictureOnLeave`, `playInBackground`, `showNotificationControls` | config plugin | API PiP del browser | | | | no | no |

Normalizzazione degli errori (estratto, la tabella completa vive in `core/errors/*.ts`):

| Segnale del motore | Codice |
|---|---|
| Media3 `ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED` (via `onError` di react-native-video) | `UNSUPPORTED_CONTAINER` |
| Media3 `ERROR_CODE_DECODING_FORMAT_UNSUPPORTED`, `ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES` | `UNSUPPORTED_CODEC` / `UNSUPPORTED_CODEC_PROFILE` / `UNSUPPORTED_RESOLUTION` |
| Media3 `ERROR_CODE_DECODER_INIT_FAILED` | `DECODER_INIT_FAILED` |
| Media3 `ERROR_CODE_IO_BAD_HTTP_STATUS` / `IO_CLEARTEXT_NOT_PERMITTED` / `IO_NETWORK_CONNECTION_TIMEOUT` | `NETWORK_HTTP_STATUS` / `NETWORK_TLS` / `NETWORK_TIMEOUT` |
| Media3 `ERROR_CODE_DRM_*` | `DRM_*` |
| AVFoundation `AVErrorFileFormatNotRecognized`, `AVErrorDecoderNotFound`, `NSURLErrorAppTransportSecurityRequiresSecureConnection` | `UNSUPPORTED_CONTAINER`, `UNSUPPORTED_CODEC`, `NETWORK_TLS` |
| `MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED` | prima il controllo statico: mixed content, poi `canPlayType`; altrimenti `UNSUPPORTED_CONTAINER` con `evidence: 'engine'` |
| hls.js `manifestLoadError` / `fragLoadError` con `response.code === 0` su URL cross-origin | `NETWORK_CORS` (il browser nasconde la causa; il messaggio dice "probabilmente CORS") |
| hls.js / Shaka `bufferAddCodecError`, Shaka `4032 CONTENT_UNSUPPORTED_BY_BROWSER` | `UNSUPPORTED_CODEC` |
| Shaka `6001 REQUESTED_KEY_SYSTEM_CONFIG_UNAVAILABLE`, `6007 LICENSE_REQUEST_FAILED` | `DRM_UNSUPPORTED_KEY_SYSTEM`, `DRM_LICENSE_REQUEST_FAILED` |
| AVPlay `PLAYER_ERROR_NOT_SUPPORTED_FILE` / `_FORMAT`, `PLAYER_ERROR_CONNECTION_FAILED` | `UNSUPPORTED_CONTAINER` / `UNSUPPORTED_CODEC`, `NETWORK_HTTP_STATUS` |
| Errore di caricamento di JASSUB / libass-wasm (WASM, OffscreenCanvas mancanti) | `UNSUPPORTED_SUBTITLE_FORMAT` non fatale, il video continua |

## 3. Selezione del motore

`classifySource()` decide il tipo: `source.kind`, poi `mimeType`, poi l'estensione dell'URL (`.m3u8`, `.mpd`, `.ism/manifest`, `rtsp://`, `.flv`, `.ts` + `live`), altrimenti `progressive`. `selectEngine(kind, capabilities)` scorre `engineOrder[kind]`, tiene solo i motori installati e prende il primo con verdetto `yes`, poi il primo `maybe`.

| Tipo | Android / Fire OS | iOS / tvOS | Vega | Chromium / Firefox / Electron | Safari / iOS WebKit | Tizen | webOS | VIDAA |
|---|---|---|---|---|---|---|---|---|
| hls | media3 | avplayer | vega-shaka | hlsjs | html-video (HLS nativo) | tizen-avplay | html-video, poi hlsjs | shaka, poi hlsjs |
| dash | media3 | vlckit se installato (solo in chiaro), altrimenti `no` (`UNSUPPORTED_STREAMING_PROTOCOL`) | vega-shaka | shaka (dashjs opt-in) | shaka (MSE/MMS) | tizen-avplay | shaka | shaka |
| smooth | media3 | no | vega-shaka | dashjs se installato, altrimenti no (Shaka 5 senza MSS) | dashjs se installato | tizen-avplay | dashjs se installato | dashjs se installato |
| mpegts-live | media3, poi libvlc-android | avplayer solo se è HLS; TS grezzo via HTTP: vlckit | no (non documentato, mpegts.js non usabile) | mpegts | mpegts (MSE/MMS) | tizen-avplay, poi mpegts | mpegts | mpegts |
| flv-live | media3 (estrattore FLV), poi libvlc-android | vlckit | no | mpegts | mpegts | mpegts | mpegts | mpegts |
| rtsp | media3 (con `RNVideo_useExoplayerRtsp`), poi libvlc-android | vlckit | no | **no** (i browser non aprono RTSP) | no | tizen-avplay *(verificare)* | no | no |
| progressive | media3, poi libvlc-android | avplayer, poi vlckit | vega-w3c | html-video | html-video | tizen-avplay | html-video | html-video |

Regole aggiuntive:
- Sul web una sorgente con `drm` va sempre a Shaka (EME). `<video>` da solo non fa DRM. Su Safari anche FairPlay HLS va a Shaka, che lo riproduce con l'HLS nativo quando `streaming.useNativeHlsForFairPlay` è attivo *(verificare il nome dell'opzione sulla versione fissata)*. hls.js con DRM solo per segmenti fMP4. AVPlay gestisce il DRM da sé.
- Una sorgente con `drm` non va mai a libvlc-android / vlckit (nessun DRM).
- Su VIDAA Shaka va prima di hls.js, perché ha il profilo `hisense` dedicato.
- Su Vega hls.js non è nella lista (richiederebbe patch fatte in casa).
- **Sottotitoli:** un ASS esterno sul web va a JASSUB; se il runtime non ha WASM/OffscreenCanvas o Chromium < 85, a @jellyfin/libass-wasm; altrimenti testo senza stile tramite Shaka o `UNSUPPORTED_SUBTITLE_FORMAT`. Un PGS esterno sul web va a libbitsub solo se la prova viene approvata. Un TTML con stile su `<video>`/hls.js/mpegts.js va a imsc 1.1.x.

## 4. canPlay(): come si costruisce il verdetto

1. **Controllo statico** (nessun I/O). Mixed content (pagina `https:`, URL `http:`) → `no` / `NETWORK_MIXED_CONTENT`. `headers` / `userAgent` su un motore con `network.customHeaders = no` → `no` / `NETWORK_HEADERS_UNSUPPORTED` (sul web `userAgent` è sempre `no`; su expo-libvlc-player solo UA e Referer). Tipo non presente nelle celle `streaming` del motore → `UNSUPPORTED_STREAMING_PROTOCOL`. Cella contenitore `no` → `UNSUPPORTED_CONTAINER`.
2. **Controllo dei codec**, quando i codec sono noti da `source.codecs` oppure, con `inspectManifest`, dal manifest letto dal parser della libreria scelta (livelli `MANIFEST_PARSED` di hls.js, varianti del manifest di Shaka). Probe a runtime:
   - **Web e TV web:** `MediaSource.isTypeSupported` / `MediaCapabilities.decodingInfo` / `canPlayType`; Tizen `webapis.avinfo` e `webapis.productinfo`; webOS `webOS.deviceInfo` (webOSTV.js).
   - **Vega:** `isTypeSupported` / `decodingInfo` del Vega Media Player.
   - **Android e Apple:** nessun probe disponibile tramite react-native-video. Si usa la tabella statica (`evidence: 'static'`). Le celle `device` danno `maybe` con un motivo che nomina il pezzo mancante. Diventano probe veri solo con l'opzione (a) del modulo nativo.
   Un codec video bloccante → `no`. Una traccia audio non supportata → `no` solo se è l'unica, altrimenti `degraded`.
3. **Controllo DRM:** `requestMediaKeySystemAccess` (web, Vega, Electron con ECS). Sul nativo: tabella statica (Widevine su Android, PlayReady solo su Android TV, FairPlay su Apple), poi l'errore DRM del motore. Robustezza sotto `videoRobustness` → `DRM_ROBUSTNESS`.
4. Tutto ciò che non si può decidere (file progressivo senza codec, celle `device` / `unknown`) → `maybe`, e il motivo dice cosa non si sa: "Codec non dichiarati; Chrome legge MKV solo con tracce H.264/VP9/AV1 + AAC/Opus, AC-3 richiede un decoder di piattaforma."

I messaggi nominano il runtime e il pezzo mancante: "Firefox non ha un decoder AC-3", "AVPlayer non apre Matroska (.mkv); il motore VLCKit non è installato", "Su Tizen MSE è limitato a 1920x1080; questa variante è 3840x2160", "Questo ASS è incorporato nel MKV; sul web serve il file .ass separato".

## 5. Cosa sta dove

```
@monktv/player
  src/core/                   TS condiviso, nessun import di piattaforma
    types.ts                  = api.ts
    store.ts                  store di PlayerState, subscribe/getState, timeUpdate limitato
    emitter.ts
    classify.ts               classifySource()
    select.ts                 engineOrder predefiniti + selectEngine()
    canplay.ts                costruzione del verdetto (§4), pura: (source, Capabilities) -> CanPlayResult
    capabilities/
      table.<platform>.ts     StaticCapabilityTable, generata da capabilities.json + MATRIX-CON-LIBRERIE
      merge.ts                statico + RuntimeProbe -> Capabilities
    errors/                   tabelle di mappatura per motore -> PlayerError
    tracks.ts                 preferenza di lingua, selezione default/forced
    react/
      usePlayer.ts, usePlayerState.ts (useSyncExternalStore), SubtitleOverlay.tsx (disegna i 'cues')
  src/engines/native/
    rn-video.tsx              adapter su react-native-video 6.x (motori media3 e avplayer)
    vlc.tsx                   adapter su expo-libvlc-player (motori libvlc-android e vlckit), peer dependency opzionale
  src/engines/web/            html-video.ts, hlsjs.ts, shaka.ts, dashjs.ts, mpegts.ts, tizen-avplay.ts
                              ognuno caricato con import() dinamico: la pagina scarica solo la libreria che usa
  src/engines/web/probe.ts    canPlayType / isTypeSupported / MediaCapabilities / EME / webapis / webOSTV.js
  src/subtitles/web/          jassub.ts, libass-wasm.ts, imsc.ts, libbitsub.ts (solo se la prova è approvata)
  src/engines/vega/           vega-w3c.ts, vega-shaka.ts, probe.ts (riusa la logica web dove l'API W3C coincide)
  src/cast/                   native.ts (react-native-google-cast), web.ts (Cast Web Sender), remote-playback.ts
  src/Player.{native,web,vega}.tsx   vista <Player> per piattaforma (estensioni di piattaforma di Metro / bundler; chiave Vega: verificare)
  plugin/                     config plugin Expo, solo configurazione: media3Version=1.11.1 e flag gradle di
                              react-native-video (IMA, RTSP), Network Security Config per http://, eccezioni ATS,
                              audio in background, PiP, attivazione del motore VLC
```

Nessuna cartella `android/` o `ios/` con codice nostro. Se si approva l'opzione (a) del §0, si aggiunge un modulo Expo `probe/` in sola lettura (Kotlin + Swift) e nient'altro.

Dipendenze:
- **peer obbligatorie (nativo):** `react-native-video@6.19.3`, `react-native` oppure `react-native-tvos@0.88.1-0` per le TV.
- **peer opzionali:** `expo-libvlc-player` (motore VLC), `react-native-google-cast` (Cast).
- **web, caricate su richiesta:** `hls.js@1.7.4`, `shaka-player@5.3.6`, `mpegts.js@1.8.2`, `dashjs@5.3.0` (opzionale), `jassub@2.5.38`, `@jellyfin/libass-wasm@4.2.4` (opzionale), `imsc@1.1.x` (opzionale).
- **Vega:** `@amazon-devices/react-native-w3cmedia@2.3.5`, Shaka costruito con le patch Amazon.
- **TV web:** `@types/tizen-tv-webapis` (solo tipi), webOSTV.js del SDK LG.

## 6. Superficie React (uguale su RN e RN Web)

```tsx
import { Player, usePlayer, usePlayerState, canPlay } from '@monktv/player';

const player = usePlayer({ url, headers, drm, subtitles }, { autoplay: true, preferredAudioLanguages: ['it'] });
const status = usePlayerState(player, s => s.status);
const error  = usePlayerState(player, s => s.error);   // error?.code === 'UNSUPPORTED_CODEC', error.message
<Player player={player} style={{ flex: 1 }} resizeMode="contain" />
```

`<Player>` disegna il `<Video>` di react-native-video (o il componente di expo-libvlc-player) su RN, un `<video>` (o l'`<object>` di AVPlay su Tizen) dentro una `View` di react-native-web sul web, e la superficie video di Vega su Vega. I sottotitoli li disegna il motore quando può. Sul web l'ASS lo disegna JASSUB in un canvas sopra il video. Per i motori che passano solo i cue a JS li disegna `SubtitleOverlay`. Focus e tasti del telecomando restano all'app (react-native-tvos / navigazione spaziale). `nativeControls` attiva l'interfaccia del motore.

## 7. Licenze

| Dipendenza | Licenza | Note |
|---|---|---|
| React Native, react-native-tvos, React Native Web | MIT | |
| react-native-video, expo-video | MIT | |
| expo-libvlc-player | MIT (wrapper) | porta libVLC / VLCKit LGPL |
| react-native-google-cast | MIT | SDK Cast con termini Google |
| AndroidX Media3 | Apache-2.0 | |
| libVLC per Android (`libvlc-all` 3.7.8) | **LGPL-2.1** | `.so` dinamici, ricollegabili |
| MobileVLCKit / TVVLCKit 3.7.x | **LGPL-2.1-or-later** | App Store con LGPL: framework dinamico e materiale per il ricollegamento; parere legale |
| Estensione FFmpeg di Media3 (solo con opzione b) | Apache-2.0 + FFmpeg LGPL-2.1+ (build ufficiale) oppure **GPL-3.0** (prebuilt Jellyfin) | Brevetti Dolby/DTS a carico di chi distribuisce |
| libass-android ass-media (solo con opzione b) | MIT (libass ISC) | |
| AVFoundation / AVKit, MediaCodec / MediaDrm | Termini SDK di piattaforma | |
| hls.js, mpegts.js, Shaka Player | Apache-2.0 | |
| dash.js | BSD-3-Clause | |
| imsc | BSD-2-Clause | |
| JASSUB | MIT (wrapper) + LGPL-2.1+ (libass), FTL/GPL (freetype), Zlib, BSL-1.0 | obblighi LGPL sul WASM incluso |
| @jellyfin/libass-wasm | MIT (wrapper) + LGPL-2.1+ | |
| libbitsub (in prova) | MIT | |
| Samsung Tizen `webapis` | Licenza SDK Samsung, API di piattaforma | |
| @types/tizen-tv-webapis | MIT | solo tipi |
| LG webOSTV.js | Termini SDK LG webOS TV | solo nella build webOS |
| Amazon Vega SDK, `@amazon-devices/react-native-w3cmedia` | Proprietaria ("See license in LICENSE") | leggere il testo prima del rilascio |
| Shaka con patch Amazon (Vega) | Apache-2.0 upstream; licenza delle patch da verificare | |
| Electron | MIT | FFmpeg incluso con H.264/AAC; brevetti a carico di chi distribuisce |
| castLabs ECS (opzionale) | MIT + CDM Widevine proprietario | firma VMP tramite castLabs EVS |
| Tauri (se scelto) | MIT o Apache-2.0 | usa la webview del sistema |

Esclusi per licenza o regola: libmpv (GPL nelle build disponibili, e richiede una shell nativa), MPVKit, MPVUI, KSPlayer, NextLib (GPL-3, in prova solo per progetti GPL).

## 8. Limiti documentati (non aggirati)

- **Browser ed Electron:** niente MKV/AVI/WMV oltre quanto dicono `canPlayType` / `isTypeSupported`; niente AC-3/E-AC-3 su Firefox e su Chrome/Electron desktop; niente DTS/TrueHD; niente passthrough; niente PGS (salvo libbitsub se approvata); ASS solo da file esterno (JASSUB); nessun User-Agent personalizzato; CORS e mixed content per ogni motore MSE.
- **Android con react-native-video:** AC-3/E-AC-3/DTS dipendono dal decoder del dispositivo o dal passthrough; TrueHD solo passthrough; ASS con stile di base; nessun probe a runtime. Si sbloccano solo con l'opzione (b) o con il motore VLC.
- **iOS/tvOS con il solo AVPlayer:** niente MKV, DTS/TrueHD, DASH, TS live grezzo, SRT/ASS/PGS esterni con HLS. Si sbloccano solo con il motore VLC, che però non ha DRM, HDR/DV, AirPlay video né PiP (3.x).
- **tvOS:** selezione tracce da verificare (non elencata nelle doc dei wrapper); nessun SDK Cast.
- **Tizen:** niente DTS su nessun anno 2018-2026; motori MSE limitati a FHD (AVPlay no); ASS con AVPlay da verificare.
- **webOS:** DTS dipende dal modello e dall'anno (assente 2020-22 e 2025); Shaka "community-supported, untested".
- **VIDAA:** nessuna tabella pubblica di codec; ogni decisione passa da un probe.
- **Vega:** DTS solo in passthrough; niente RTSP, FLV live, TS live, PiP, velocità; niente hls.js/dash.js.
- **Desktop:** solo quanto offre Chromium; DRM solo con castLabs ECS (Widevine L3, niente VMP su Linux).
- **Ovunque:** Dolby Vision profilo 7 non va come DV.

## 9. Modifiche da fare in `api.ts`

- `EngineId`: togliere `'mpvkit'`. Il commento "native (Expo Modules API)" diventa "native via react-native-video (media3, avplayer) ed expo-libvlc-player (libvlc-android, vlckit)". Gli id restano quelli dei player, non dei wrapper.
- `ProbeApi`: `MediaCodecList`, `AudioCapabilities`, `MediaDrm`, `AVURLAsset.isPlayableExtendedMIMEType`, `VTIsHardwareDecodeSupported`, `AVPlayer.availableHDRModes` restano solo se si approva il modulo probe (opzione a). Altrimenti sul nativo vale solo `'static-table'`.
- `ErrorCode`: `ENGINE_NOT_INSTALLED` copre anche "estensione Media3 non disponibile con react-native-video".
- Opzioni: aggiungere un campo per il renderer dei sottotitoli sul web (`'jassub' | 'libass-wasm' | 'none'`) e, se approvata, `'libbitsub'` per PGS.
- Correzioni già note: pacchetto Vega `@amazon-devices/react-native-w3cmedia` (non `w3c-media`); AVPlay `WIDEVINE_CDM` (non `WIDEVINE_CLASSIC`); header AVPlayer: solo User-Agent e cookie sono documentati da Apple.
