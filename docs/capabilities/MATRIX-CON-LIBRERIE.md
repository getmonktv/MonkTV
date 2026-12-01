# Matrice delle capacità con le librerie

Aggiornata al 27-11-2026. È la stessa tabella di [`MATRIX.md`](./MATRIX.md), con le stesse righe e colonne, ma ora conta anche le librerie **adottate** e **opzionali** di [`LIBRERIE.md`](./LIBRERIE.md). Le librerie "in prova" non cambiano nessuna cella: compaiono solo nelle note.

Le note numeriche (¹ … ¹⁸) sono quelle di `MATRIX.md` e valgono ancora. Le note con lettera (ᴬ … ᴹ) spiegano le celle cambiate.

## Legenda

- ✅ funziona · ❌ non funziona · ⚠️ dipende dal dispositivo, dal modello o dalla configurazione.
- **`X→Y Libreria`**: la cella è cambiata rispetto a `MATRIX.md`. X è il valore di partenza, Y quello nuovo, poi la libreria che causa il cambio.
- Le celle senza freccia sono identiche a `MATRIX.md`.
- **ᵛ** = solo con il motore VLC opzionale (libVLC su Android, VLCKit / TVVLCKit su Apple). Da React Native ci si arriva solo con expo-libvlc-player, che è **in prova** e richiede la firma dell'utente. Senza, la cella torna al valore di partenza.
- **ᴺ** = solo se l'estensione Media3 (FFmpeg o libass-android) viene agganciata al player nel nostro codice nativo. Con react-native-video, il wrapper scelto, non si raggiunge. Senza, la cella torna al valore di partenza (decisione aperta 1).
- Celle senza ᵛ né ᴺ: il cambio vale con lo stack consigliato così com'è.

**Motori e librerie per colonna:** Android = Media3 ExoPlayer 1.11.1 (via react-native-video) · iOS/tvOS = AVPlayer (via react-native-video), VLCKit 3 opt-in · Tizen = AVPlay, più `<video>` + hls.js / Shaka / mpegts.js · webOS = `<video>` nativo + hls.js / Shaka / mpegts.js · VIDAA = `<video>` + Shaka / hls.js · Vega OS = Vega Media Player + Shaka con patch Amazon · Chrome/Edge, Firefox, Safari = `<video>` + hls.js / mpegts.js / Shaka (+ JASSUB) · **Desktop = Electron stock con gli stessi adapter web (prima: libmpv, ora escluso)**, castLabs ECS opzionale per Widevine.

## 1. Tabella

| Capacità | Android / Android TV | iOS / iPadOS | tvOS | Tizen | webOS | VIDAA | Vega OS | Chrome / Edge | Firefox | Safari | Desktop (Electron; prima mpv) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| MKV | ✅ | ❌ᵛ→✅ᵛ VLCKitᴬ | ❌ᵛ→✅ᵛ TVVLCKitᴬ | ✅¹ | ✅¹ | ⚠️¹ | ✅¹ | ⚠️¹ | ✅¹ | ❌ | ✅→⚠️¹ Electronᴹ |
| HEVC 10-bit | ⚠️² | ✅ | ✅ | ✅ | ✅ | ⚠️² | ✅ | ⚠️² | ⚠️² | ✅ | ✅→⚠️² Electronᴹ |
| AV1 | ⚠️³ | ⚠️³ | ⚠️³ | ⚠️³ | ⚠️³ | ⚠️³ | ✅ | ✅ | ✅ | ⚠️³ | ✅ |
| AC-3 / E-AC-3 | ✅⁴ᴺ ᴮ | ✅ | ✅ | ✅ | ✅ | ⚠️⁴ | ✅⁴ | ❌⁴ | ❌ | ✅ | ✅→❌ Electronᴹ |
| DTS | ✅⁵ᴺ ᴮ | ❌ᵛ→✅ᵛ VLCKitᴬ | ❌ᵛ→✅ᵛ TVVLCKitᴬ | ❌ | ⚠️⁵ | ⚠️⁵ | ⚠️⁵ | ❌ | ❌ | ❌ | ✅→❌ Electronᴹ |
| TrueHD | ⚠️⁶→✅ᴺ FFmpeg / ✅ᵛ libVLCᶜ | ❌ᵛ→✅ᵛ VLCKitᴬ | ❌ᵛ→✅ᵛ TVVLCKitᴬ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅⁶→❌ Electronᴹ |
| Dolby Atmos | ⚠️⁷ | ✅⁷ | ✅⁷ | ⚠️⁷ | ⚠️⁷ | ⚠️⁷ | ⚠️⁷ | ❌ | ❌ | ⚠️⁷ | ⚠️⁷→❌ Electronᴹ |
| HLS live | ✅ | ✅ | ✅ | ✅ | ✅⁸ | ✅⁸ | ✅⁸ | ✅⁸ | ✅⁸ | ✅ | ⚠️⁸→✅ hls.jsᴸ |
| MPEG-TS live (IPTV `.ts`) | ⚠️⁹→✅ᵛ libVLCᴰ | ❌ᵛ→✅ᵛ VLCKitᴬ | ❌ᵛ→✅ᵛ TVVLCKitᴬ | ⚠️⁹ | ⚠️⁹ | ⚠️⁹ | ⚠️⁹ | ✅⁹ | ✅⁹ | ✅⁹ | ✅→✅⁹ mpegts.jsᴸ |
| DASH | ✅ | ❌ᵛ→⚠️ᵛ VLCKitᴱ | ❌ᵛ→⚠️ᵛ TVVLCKitᴱ | ✅ | ⚠️¹⁰ | ✅¹⁰ | ✅ | ✅ | ✅ | ✅¹⁰ | ⚠️¹⁰→✅ Shakaᴸ |
| HDR10 | ⚠️¹¹ | ✅ | ✅ | ⚠️¹¹ | ⚠️¹¹ | ⚠️¹¹ | ✅¹¹ | ⚠️¹¹ | ⚠️¹¹ | ✅ | ⚠️¹¹ |
| Dolby Vision (P5 / P8) | ⚠️¹² | ✅ | ✅¹² | ❌¹² | ⚠️¹² | ⚠️¹² | ⚠️¹² | ⚠️¹² | ❌¹² | ✅¹² | ⚠️¹² |
| Passthrough audio (HDMI) | ⚠️¹³ | ❌ | ❌¹³ | ⚠️¹³ | ⚠️¹³ | ⚠️¹³ | ✅¹³ | ❌ | ❌ | ❌ | ✅¹³→❌ Electronᴹ |
| Sottotitoli ASS con stile | ⚠️ᵛ¹⁴→✅ᴺ libass-android / ✅ᵛ libVLCᶠ | ❌ᵛ→✅ᵛ VLCKitᴬ | ❌ᵛ→✅ᵛ TVVLCKitᴬ | ❌→⚠️ JASSUB / libass-wasmᴳ | ❌→⚠️ JASSUB / libass-wasmᴳ | ❌¹⁴→⚠️ libass-wasmᴳ | ❌ | ❌¹⁴→✅ JASSUBᴴ | ❌¹⁴→✅ JASSUBᴴ | ❌¹⁴→✅ JASSUBᴴ | ✅ (mpv→JASSUB)ᴴ |
| Sottotitoli PGS | ✅ | ❌ᵛ→✅ᵛ VLCKitᴬ | ❌ᵛ→✅ᵛ TVVLCKitᴬ | ❌ᴵ | ❌ᴵ | ❌ᴵ | ❌ | ❌ᴵ | ❌ᴵ | ❌ᴵ | ✅→❌ Electronᴹ |
| DRM | ✅ WV¹⁶ | ✅ FP | ✅ FP | ✅ WV/PR¹⁶ | ✅ WV/PR¹⁶ | ✅ WV/PR¹⁶ | ✅ WV/PR¹⁶ | ✅ WV¹⁶ | ✅ WV¹⁶ | ✅ FP | ❌→⚠️ WV castLabs ECSᴶ |
| HTTP in chiaro (`http://`) | ⚠️¹⁷ | ⚠️¹⁷ | ⚠️¹⁷ | ✅¹⁷ | ✅¹⁷ | ⚠️¹⁷ | ⚠️¹⁷ | ⚠️¹⁷ | ⚠️¹⁷ | ⚠️¹⁷ | ✅¹⁷→⚠️¹⁷ Electronᴷ |
| CORS | ✅ | ✅ | ✅ | ⚠️¹⁸ | ⚠️¹⁸ | ⚠️¹⁸ | ✅¹⁸ | ⚠️¹⁸ | ⚠️¹⁸ | ⚠️¹⁸ | ✅→⚠️¹⁸ Electronᴷ |

## 2. Note sulle celle cambiate

**ᴬ VLCKit 3 su iOS / tvOS** (MobileVLCKit 3.7.5, TVVLCKit 3.7.4, LGPL-2.1+, adottato come motore opt-in). È lo stesso pod che VideoLAN usa nelle app VLC dell'App Store. Apre MKV e TS live, decodifica DTS/DTS-HD e TrueHD in PCM, mostra ASS (libass) e PGS. Nessun DRM, nessuna segnalazione HDR/DV, niente AirPlay video, niente PiP sulla 3.x. Da React Native serve expo-libvlc-player (in prova, firma utente). Il wrapper react-native-vlc-media-player è scartato perché fissa VLCKit 3.5.1.

**ᴮ AC-3 / E-AC-3 e DTS su Android.** Il valore resta ✅ come in `MATRIX.md`, ma ora porta il segno ᴺ: il ✅ garantito richiede l'estensione FFmpeg di Media3 (build ufficiale LGPL, oppure il prebuilt Jellyfin `media3-ffmpeg-decoder 1.9.0+1`, GPL-3). react-native-video non ha un flag per aggiungerla. Con il solo wrapper la cella vale ⚠️: decoder del dispositivo (comune sui TV) o passthrough. Per DTS anche libVLC (ᵛ) decodifica o fa passthrough.

**ᶜ TrueHD su Android.** Prima: solo passthrough dove HAL e amplificatore lo supportano. Ora: decodifica in PCM fino a 7.1 con l'estensione FFmpeg (ᴺ, decoder `mlp`/`truehd`) oppure con libVLC (ᵛ). Gli oggetti Atmos si perdono.

**ᴰ MPEG-TS live su Android.** Media3 da solo resta ⚠️ (TsExtractor, niente seek né DVR). libVLC 3.7.8 (opzionale, LGPL-2.1) legge il TS IPTV continuo, anche con MPEG-2 video e audio MP2.

**ᴱ DASH su iOS / tvOS.** VLCKit legge DASH solo in chiaro, senza DRM. Per questo ⚠️ e non ✅.

**ᶠ ASS su Android.** libass-android ass-media 0.5.1 (MIT, adottata) dà lo stile completo sul motore Media3, come in jellyfin-androidtv e Wholphin. Si integra avvolgendo il `RenderersFactory` di Media3 (`AssRenderersFactory`) e aggiungendo `AssSubtitleView`: con react-native-video non si può fare, quindi ᴺ. In alternativa libVLC (ᵛ). Con il solo wrapper la cella resta ⚠️ (stile di base di Media3).

**ᴳ ASS su Tizen, webOS, VIDAA.** JASSUB (adottata) richiede Chromium 85+ (Tizen e webOS recenti) e lavora sopra un `<video>`. Sui firmware più vecchi c'è @jellyfin/libass-wasm (opzionale), lo stesso usato da Jellyfin sulle TV. È ⚠️ e non ✅ perché: (1) funziona solo con il file ASS separato; (2) su Tizen il motore predefinito è AVPlay, che non usa `<video>`, quindi il renderer va verificato con AVPlay oppure si usa il percorso `<video>` + MSE (limitato a FHD); (3) su webOS la pipeline nativa va verificata allo stesso modo; (4) su VIDAA la versione di Chromium per modello non è documentata e JASSUB non elenca VIDAA, quindi resta libass-wasm. Su Vega nessun renderer: non c'è DOM.

**ᴴ ASS su Chrome/Edge, Firefox, Safari ed Electron.** JASSUB 2.5.38 disegna l'ASS con tutti gli stili sopra `<video>` (Chrome 85, Firefox 105, Safari 17 come minimi). È usata da vidstack, ArtPlayer, Kyoo, Seanime. Vale per un file ASS esterno: l'ASS incorporato in un MKV non si può estrarre senza demux lato client. In Electron il valore resta ✅, ma ora viene da JASSUB e non da mpv. La nota 14 di `MATRIX.md` (che escludeva libass-WASM) va corretta: la regola ammette i renderer.

**ᴵ PGS sul web e sulle TV web.** Nessun cambio, perché libbitsub (MIT, usata da jellyfin-web 12.x) è solo **in prova**. Se la prova riesce, queste celle passano a ⚠️/✅ per i file `.sup` esterni.

**ᴶ DRM su desktop.** Electron stock non ha il CDM Widevine. castLabs ECS (opzionale, v45.2.1+wvcus) lo aggiunge su Windows e macOS. È ⚠️ perché: serve la firma VMP tramite un account castLabs EVS, su Linux non c'è VMP, è solo Widevine L3 (risoluzione limitata dalle licenze) e non c'è PlayReady. Con Tauri su Windows WebView2 darebbe solo PlayReady.

**ᴷ HTTP in chiaro e CORS su desktop.** Con mpv nessuna delle due regole si applicava. In Electron le librerie MSE lavorano come in un browser: CORS vale, e una pagina caricata in `https` blocca i media `http`. Electron permette di cambiare header e User-Agent con `session.webRequest` (API documentata). Se usarla anche per gli header CORS è una scelta da fare con cautela, perché somiglia a un aggiramento.

**ᴸ HLS, TS live, DASH su desktop.** Ora passano dagli adapter web dentro Electron: hls.js (anche LL-HLS, prima con mpv non era ottimizzato), Shaka per DASH, mpegts.js per il TS live. Il TS live porta i limiti della nota 9: niente MPEG-2 video, niente MP2, AC-3 senza audio su Chromium, niente DVR.

**ᴹ Desktop: cosa si perde lasciando mpv.** libmpv in Electron/Tauri è scartato: non esiste un modulo collaudato, e farlo vorrebbe dire scrivere la nostra shell nativa (vietato). Electron ha lo stesso Chromium del browser, quindi: MKV solo con codec web; HEVC solo con decoder hardware (supporto non documentato da Electron, da verificare); niente AC-3/E-AC-3, DTS, TrueHD, Atmos, passthrough, PGS.

## 3. Riepilogo dei cambiamenti

| | Celle | Dove |
|---|---|---|
| Migliorano senza condizioni | 9 | ASS su Chrome/Edge, Firefox, Safari (JASSUB) e su Tizen, webOS, VIDAA (JASSUB / libass-wasm, ⚠️). HLS live, DASH e DRM (con ECS) su desktop |
| Migliorano solo con il motore VLC (ᵛ) | 15 | iOS e tvOS: MKV, DTS, TrueHD, TS live, DASH, ASS, PGS. Android: TS live |
| Migliorano solo con l'estensione Media3 nativa (ᴺ) o con VLC | 2 | Android: TrueHD, ASS |
| Valore uguale ma ora condizionato (ᴺ) | 2 | Android: AC-3/E-AC-3, DTS |
| Peggiorano | 11 | Tutte sulla colonna Desktop: MKV, HEVC, AC-3, DTS, TrueHD, Atmos, TS live (ora con limiti), passthrough, PGS, HTTP, CORS |
| Restano uguali | il resto | In particolare AV1, HDR10, Dolby Vision, Atmos, DRM su mobile e TV: dipendono dall'hardware, e nessuna libreria conforme li cambia |

**Cosa conta di più**
1. Il guadagno sicuro è l'**ASS con stile sul web** (JASSUB). Sulle TV web c'è con alcuni limiti.
2. Quasi tutti i guadagni sul nativo dipendono da **due decisioni aperte**: il motore VLC tramite expo-libvlc-player (firma dell'utente) e il modulo nativo per le estensioni Media3.
3. La colonna Desktop **peggiora**: il "desktop = mpv" di `MATRIX.md` non si può spedire con la regola attuale. Il desktop diventa un browser Chromium con le stesse lacune di Chrome.
4. Nessuna libreria cambia le celle legate all'hardware (HDR, Dolby Vision, Atmos, AV1 4K) né AC-3/DTS su Chrome/Firefox.
