# Matrice delle capacità di riproduzione

Aggiornata al 27-11-2026. I dati completi, cella per cella, sono in [`capabilities.json`](./capabilities.json). Questo file ne è il riassunto.

Regola del progetto: usiamo solo player esistenti e mantenuti, nel modo documentato. Niente patch, niente transcodifica o remux lato client. Se un player standard non riproduce qualcosa, lo trattiamo come limite documentato e non cerchiamo modi per aggirarlo.

## 1. Tabella riassuntiva

**Legenda**
- ✅ funziona con il motore principale della piattaforma.
- ❌ non funziona.
- ⚠️ dipende dal dispositivo, dal modello o dalla configurazione. Il numero rimanda alla nota della riga.
- ᵛ (es. ❌ᵛ): non funziona con il motore principale, ma funziona con VLCKit / libVLC installato come motore opzionale.
- Un numero accanto a ✅ o ❌ indica una precisazione nella nota della riga.

**Motori principali:** Android = Media3 ExoPlayer · iOS/tvOS = AVPlayer · Tizen = AVPlay · webOS = `<video>` nativo + librerie MSE · VIDAA = `<video>` + Shaka · Vega OS = Vega Media Player + Shaka (pacchetto Amazon) · Chrome/Edge, Firefox, Safari = `<video>` + hls.js / mpegts.js / Shaka · Desktop = libmpv dentro Electron o Tauri.

| Capacità | Android / Android TV | iOS / iPadOS | tvOS | Tizen | webOS | VIDAA | Vega OS | Chrome / Edge | Firefox | Safari | Desktop (mpv) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| MKV | ✅ | ❌ᵛ | ❌ᵛ | ✅¹ | ✅¹ | ⚠️¹ | ✅¹ | ⚠️¹ | ✅¹ | ❌ | ✅ |
| HEVC 10-bit | ⚠️² | ✅ | ✅ | ✅ | ✅ | ⚠️² | ✅ | ⚠️² | ⚠️² | ✅ | ✅ |
| AV1 | ⚠️³ | ⚠️³ | ⚠️³ | ⚠️³ | ⚠️³ | ⚠️³ | ✅ | ✅ | ✅ | ⚠️³ | ✅ |
| AC-3 / E-AC-3 | ✅⁴ | ✅ | ✅ | ✅ | ✅ | ⚠️⁴ | ✅⁴ | ❌⁴ | ❌ | ✅ | ✅ |
| DTS | ✅⁵ | ❌ᵛ | ❌ᵛ | ❌ | ⚠️⁵ | ⚠️⁵ | ⚠️⁵ | ❌ | ❌ | ❌ | ✅ |
| TrueHD | ⚠️⁶ | ❌ᵛ | ❌ᵛ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅⁶ |
| Dolby Atmos | ⚠️⁷ | ✅⁷ | ✅⁷ | ⚠️⁷ | ⚠️⁷ | ⚠️⁷ | ⚠️⁷ | ❌ | ❌ | ⚠️⁷ | ⚠️⁷ |
| HLS live | ✅ | ✅ | ✅ | ✅ | ✅⁸ | ✅⁸ | ✅⁸ | ✅⁸ | ✅⁸ | ✅ | ⚠️⁸ |
| MPEG-TS live (IPTV `.ts`) | ⚠️⁹ | ❌ᵛ | ❌ᵛ | ⚠️⁹ | ⚠️⁹ | ⚠️⁹ | ⚠️⁹ | ✅⁹ | ✅⁹ | ✅⁹ | ✅ |
| DASH | ✅ | ❌ᵛ | ❌ᵛ | ✅ | ⚠️¹⁰ | ✅¹⁰ | ✅ | ✅ | ✅ | ✅¹⁰ | ⚠️¹⁰ |
| HDR10 | ⚠️¹¹ | ✅ | ✅ | ⚠️¹¹ | ⚠️¹¹ | ⚠️¹¹ | ✅¹¹ | ⚠️¹¹ | ⚠️¹¹ | ✅ | ⚠️¹¹ |
| Dolby Vision (P5 / P8) | ⚠️¹² | ✅ | ✅¹² | ❌¹² | ⚠️¹² | ⚠️¹² | ⚠️¹² | ⚠️¹² | ❌¹² | ✅¹² | ⚠️¹² |
| Passthrough audio (HDMI) | ⚠️¹³ | ❌ | ❌¹³ | ⚠️¹³ | ⚠️¹³ | ⚠️¹³ | ✅¹³ | ❌ | ❌ | ❌ | ✅¹³ |
| Sottotitoli ASS con stile | ⚠️ᵛ¹⁴ | ❌ᵛ | ❌ᵛ | ❌ | ❌ | ❌¹⁴ | ❌ | ❌¹⁴ | ❌¹⁴ | ❌¹⁴ | ✅ |
| Sottotitoli PGS | ✅ | ❌ᵛ | ❌ᵛ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| DRM | ✅ WV¹⁶ | ✅ FP | ✅ FP | ✅ WV/PR¹⁶ | ✅ WV/PR¹⁶ | ✅ WV/PR¹⁶ | ✅ WV/PR¹⁶ | ✅ WV¹⁶ | ✅ WV¹⁶ | ✅ FP | ❌ |
| HTTP in chiaro (`http://`) | ⚠️¹⁷ | ⚠️¹⁷ | ⚠️¹⁷ | ✅¹⁷ | ✅¹⁷ | ⚠️¹⁷ | ⚠️¹⁷ | ⚠️¹⁷ | ⚠️¹⁷ | ⚠️¹⁷ | ✅¹⁷ |
| CORS | ✅ | ✅ | ✅ | ⚠️¹⁸ | ⚠️¹⁸ | ⚠️¹⁸ | ✅¹⁸ | ⚠️¹⁸ | ⚠️¹⁸ | ⚠️¹⁸ | ✅ |

### Note della tabella

1. **MKV.** Tizen e webOS lo leggono solo con il player nativo (AVPlay, `<video>`), non con le librerie MSE. Vega lo legge solo in "URL mode" (file progressivo). VIDAA: forse con `<video src>`, ma non è documentato. Chrome: funziona in `<video>`, ma Chromium non lo documenta e MSE non lo accetta. Shaka ha un modulo MKV solo nella build sperimentale. Firefox: dalla 145, con AVC/HEVC/VP8/VP9/AV1/AAC/Opus/Vorbis. AC-3, DTS e FLAC dentro MKV non sono elencati.
2. **HEVC 10-bit.** Android: il profilo Main10 è opzionale. C'è sui dispositivi HDR. Va controllato con `MediaCodecList`. VIDAA: va verificato con un probe. Chrome/Edge: serve un decoder hardware (Windows, Linux). Edge su Windows richiede anche le "HEVC Video Extensions". Firefox: Windows dalla 134, macOS dalla 136, Linux dalla 137.
3. **AV1.** Android: hardware solo sui SoC recenti. Il decoder è obbligatorio da Android 14. L'estensione software `decoder_av1` non regge il 4K sui SoC TV. iOS: hardware solo da A17 Pro / M3. tvOS: la pagina specifiche Apple mostra ormai solo l'Apple TV 4K di 4ª generazione, che elenca AV1. I modelli precedenti non hanno AV1 hardware. Tizen: dal 2020, escluso il gruppo 20TV_BASIC2. È legato a WebM, quindi MP4/MKV vanno provati. webOS: dalla 5.0 (2020), solo in MKV e MP4. VIDAA: non documentato. Safari: Mac M3 e successivi, iPhone 15 Pro, iPhone 16 e successivi. Su Apple, VLCKit lo decodifica in software (dav1d).
4. **AC-3 / E-AC-3.** Android: decoder del dispositivo (comune sui TV) o passthrough. Altrimenti decodifica con l'estensione FFmpeg di Media3, che va compilata da sorgente perché Google non la pubblica su Maven. Fire TV: il decoder Dolby di sistema fa il downmix a stereo. Vega: dipende dal TV collegato, va verificato con `decodingInfo`. VIDAA: verificare con `isTypeSupported('audio/mp4; codecs="ec-3"')`. Chrome ed Electron: disattivati nelle build desktop. Edge su Windows non è verificato, va provato a runtime.
5. **DTS.** Android: passthrough se l'amplificatore lo supporta. Altrimenti decodifica con l'estensione FFmpeg (decoder `dca`, anche DTS-HD MA lossless). Gli oggetti DTS:X si perdono. webOS: dipende dall'anno del modello. Sì sui 2018-19. No sui 2020-22, anche se le tabelle LG lo elencano. Sì solo su alcuni modelli 2023-24. No sui 2025. Va rilevato per dispositivo. VIDAA: non documentato, consideriamolo assente finché il probe non dice di sì. Vega: solo passthrough HDMI. Senza un amplificatore DTS non c'è audio. Apple: VLCKit decodifica in PCM. Apple TV non invia mai il bitstream DTS.
6. **TrueHD.** Android: passthrough solo dove l'HAL e l'amplificatore lo supportano (su Fire TV non è documentato). Altrimenti l'estensione FFmpeg decodifica fino a 7.1 PCM, senza gli oggetti Atmos. VLCKit decodifica in PCM. mpv decodifica o invia il bitstream (`--audio-spdif=truehd`).
7. **Atmos** (E-AC-3 JOC, e TrueHD Atmos in passthrough). Android: Atmos completo solo con passthrough E-AC-3 JOC (API 28 / Fire OS 7+) o con un decoder che supporta JOC. Altrimenti solo i canali base. Su Google Pixel il fallback MediaCodec è stato tolto in Media3 1.11.0. Apple: solo E-AC-3 JOC (tvOS 12+). Apple TV lo invia tramite Dolby MAT. Tizen, webOS, VIDAA, Vega: non documentato, va provato sul dispositivo. Safari: HLS su dispositivi Apple con audio spaziale (non verificato). mpv: solo inviando il bitstream all'amplificatore.
8. **HLS live.** webOS: l'HLS nativo non supporta `EXT-X-PROGRAM-DATE-TIME` né `DATERANGE` e va solo a velocità 1.0. hls.js su MSE copre questi casi. VIDAA: tramite Shaka. La fonte è una copia non ufficiale della guida. Vega: Shaka (pacchetto Amazon) in modalità MSE. Amazon non dà indicazioni sul live. Chrome/Firefox: tramite hls.js. Chrome 141+ ha un HLS nativo, ma teniamo hls.js perché è prevedibile. mpv: funziona tramite FFmpeg, LL-HLS non è ottimizzato (non verificato).
9. **MPEG-TS live** (flusso `.ts` continuo via HTTP, tipico IPTV). Android: si riproduce con `TsExtractor`, senza seek e senza DVR (non verificato). Apple: AVPlayer no. Si usa la variante `.m3u8` del provider, oppure VLCKit. Tizen: AVPlay accetta TS, ma il live continuo non è documentato. L'alternativa è mpegts.js (H.264/AAC, max FHD). webOS: solo mpegts.js, che non supporta video MPEG-2. VIDAA: mpegts.js, non testato. Vega: non documentato. mpegts.js non è utilizzabile (mancano Fetch `ReadableStream` e i worker). Browser: mpegts.js con video H.264/H.265/AV1 e audio AAC/MP3/Opus (AC-3 solo su Safari). Niente MPEG-2 video, niente audio MP2, niente DVR.
10. **DASH.** webOS: nessun DASH nativo. Solo Shaka o dash.js su MSE. Shaka indica webOS come "community-supported, untested". VIDAA: Shaka su MSE, la fonte è una copia non ufficiale della guida. Safari: Shaka o dash.js su MSE. Su iPhone solo con ManagedMediaSource (iOS 17.1+). VLCKit legge DASH ma senza DRM. mpv: tramite FFmpeg, non verificato.
11. **HDR10.** Dipende sempre dallo schermo. Android: dispositivo HDR più un decoder Main10 HDR. Tizen: `webapis.avinfo.isHdrTvSupport()`. webOS: modelli HDR, ma solo i documenti consumer di LG lo dicono. VIDAA: non documentato. Vega: serve un TV HDR, verificare con `decodingInfo`. Chrome/Edge/Firefox: schermo HDR con HDR attivo nel sistema operativo, verificare con MediaCapabilities. mpv: uscita HDR vera solo su Wayland, D3D11 o winvk con `--vo=gpu-next`. Altrove fa tone mapping.
12. **Dolby Vision.** Android: DV completo solo con un decoder DV. Senza decoder il P8 va come HDR10/HLG base e il P5 non si vede correttamente. tvOS: P5 e P8.1. Il P8.4 non è nella scheda Apple TV. Tizen: nessun DV (fonte secondaria, TechRadar). Il P8 va come HDR10. webOS: modelli DV, profili 5 e 8 in TS e MP4. MKV non confermato. VIDAA: modelli DV, non documentato. Vega: P8 da verificare con `decodingInfo`, P5 non documentato. Chrome/Edge: solo Windows e solo flussi cifrati (EME). Firefox: nessun DV, il P8 va come HDR10 base. Safari: non verificato. mpv: usa i metadati DV solo per il tone mapping.
   **Profilo 7 (dual-layer):** non va come DV da nessuna parte. Unica eccezione: Android con un decoder DV che dichiara `DvheDtb`, che è raro. Convertire P7 in P8 è vietato dalla regola del progetto.
13. **Passthrough.** Android: sui box TV è automatico tramite `AudioCapabilities` (AC-3, E-AC-3, JOC, AC-4, DTS, DTS-HD, TrueHD), nei limiti di HAL ed EDID. Sui telefoni no. Su Fire TV il Dolby cifrato non passa. tvOS: niente bitstream della sorgente. Esce PCM, Dolby Digital 5.1 ricodificato o Dolby MAT. Tizen, webOS, VIDAA: il TV è il decoder. Il bitstream verso eARC è un'impostazione dell'utente, senza API per l'app. Vega: passthrough Dolby e DTS, dipende dall'amplificatore. mpv: `--audio-spdif` (ac3, dts, dts-hd, eac3, truehd).
14. **ASS.** Android Media3: stili base (posizione, colore, grassetto/corsivo). Niente font incorporati, animazioni o karaoke. libVLC dà la resa completa. Browser: Shaka mostra il testo ASS senza stile. VIDAA: il report cita un renderer ASS su canvas (usato da Stremio). È fuori dai player standard, quindi qui vale ❌. Un renderer libass-WASM è escluso dalla regola del progetto.
15. **PGS.** Nessun player web o TV lo supporta. Android (Media3) lo legge da MKV. Su Apple serve VLCKit. mpv lo mostra.
16. **DRM.** WV = Widevine, PR = PlayReady, FP = FairPlay. Android: PlayReady solo su Android TV. Il livello L1/L3 dipende dal dispositivo. ClearKey solo in DASH. Tizen: Widevine L1 solo per VOD. PlayReady è deprecato. webOS: PlayReady tramite il servizio luna (pipeline nativa). Widevine solo via EME. Shaka segna il DRM su webOS come "untested". VIDAA: fonte secondaria. Vega: EME solo in modalità MSE, non sui file in URL mode. Chrome/Edge: Widevine L3 su desktop, quindi la licenza limita la risoluzione. Edge ha anche PlayReady su Windows. Firefox: l'utente deve abilitare il DRM. Electron upstream non include il CDM (serve Castlabs ECS). VLCKit, libVLC e mpv non hanno DRM.
17. **HTTP in chiaro.** Android: bloccato di default da Android 9. Si abilita con la Network Security Config, che è il meccanismo standard. iOS/tvOS: ATS blocca `http://`. `NSAllowsArbitraryLoadsForMedia` esiste, ma Apple dice di usarla "solo per media cifrati" e chiede una giustificazione in App Review. L'alternativa è `NSExceptionDomains` per dominio. Per tvOS la chiave non è elencata nei metadati (non verificato). Tizen: permesso, ma gli host vanno autorizzati in `config.xml` (non verificato). webOS: permesso. Un'app ospitata in HTTPS però ha il blocco "mixed content" sui player MSE. VIDAA: app ospitata, quindi lo stesso blocco mixed content (dedotto). Vega: nessun documento, va provato. Browser: da una pagina `https` i media `http` vengono bloccati o forzati in https. mpv: nessuna cella nel report. FFmpeg/libcurl non applicano policy di questo tipo (da verificare).
18. **CORS.** ✅ qui significa che CORS non blocca, perché il player è nativo. ⚠️ significa che CORS vale per i player MSE (hls.js, Shaka, mpegts.js, dash.js): il server deve inviare `Access-Control-Allow-Origin`. `<video src>` non ne ha bisogno. Tizen: AVPlay non è soggetto a CORS (dedotto), i player MSE sì. Vega: il fetch di React Native non ha un'origine browser, quindi CORS non si applica (dedotto). La WebView di Vega invece lo applica.

## 2. Piattaforma per piattaforma

### Android, Android TV, Google TV, Fire TV (Fire OS 6/7/8)

**Motore scelto:** AndroidX Media3 ExoPlayer 1.11.x con i decoder MediaCodec del dispositivo, più l'estensione ufficiale FFmpeg di Media3 per l'audio. libVLC è il motore opzionale.

**Perché:** è il player ufficiale di Android. È l'unico con Widevine nativo, PlayReady su Android TV, HDR/DV passato alla superficie video, passthrough HDMI automatico, MediaSession, Cast, HLS (anche LL-HLS) e DASH.

**Cosa può fare**
- Contenitori: MP4, MKV, WebM, TS, AVI, FLV (senza seek), Ogg, WAV, FLAC, MP3.
- Audio: AAC, MP3, Opus, Vorbis, FLAC sempre. AC-3, E-AC-3, DTS, TrueHD, MP2 con l'estensione FFmpeg o con passthrough.
- Streaming: HLS VOD e live, LL-HLS, DASH, Smooth Streaming, RTSP (solo H.264/AAC/AC-3).
- Sottotitoli: SRT, WebVTT, TTML, PGS, VobSub, DVB, CEA-608/708, ASS con stile di base.
- Rete: header e User-Agent personalizzati, proxy, nessun CORS.

**Cosa NON può fare**
- H.264 10-bit, MPEG-2, VC-1, MPEG-4 ASP se il dispositivo non ha il decoder. Media3 non ha un decoder video software funzionante. Questi file vanno a libVLC.
- Dolby Vision P7 (salvo decoder `DvheDtb`), P5 senza decoder DV, metadati DV senza decoder DV.
- ASS completo (font, animazioni, karaoke).
- FairPlay, AirPlay, PlayReady sui telefoni, ClearKey fuori da DASH.
- HLS Sample-AES, SCTE-35, interstitial live. TS dentro DASH.
- Seek su FLV e su TS live continuo.
- Passthrough sui telefoni. Bitstream Dolby cifrato su Fire TV.
- Oggetti Atmos e DTS:X quando l'audio è decodificato in PCM.
- Google Cast su Fire TV (manca Play Services).
- Cambio garantito della frequenza HDMI: Media3 offre solo OFF e ONLY_IF_SEAMLESS.

**HTTP / CORS:** `http://` è bloccato da Android 9 in poi. Si abilita con la Network Security Config, globalmente o per dominio. CORS non esiste per lo stack HTTP nativo.

**Note:** l'estensione FFmpeg non è su Maven. Va compilata (NDK, FFmpeg 6.0) senza `--enable-gpl` per restare LGPL. Fire TV usa lo stesso stack. I branch patchati da Amazon per ExoPlayer non si usano, per la regola "niente patch".

### iOS / iPadOS

**Motore scelto:** AVPlayer / AVKit. VLCKit 3.x (MobileVLCKit 3.7.0) è il motore opzionale.

**Perché:** è l'unico motore Apple con FairPlay, HEVC e AV1 hardware, Dolby Vision, HDR10+, HLG, Atmos, PiP, AirPlay e LL-HLS. VLCKit copre i formati che AVFoundation rifiuta. MPVKit si dichiara "solo per imparare" e poco mantenuto, quindi non va in produzione.

**Cosa può fare**
- MP4/MOV, HLS (TS o fMP4), LL-HLS.
- H.264, HEVC 8/10-bit, AV1 sui chip recenti.
- AAC, MP3, AC-3, E-AC-3, Atmos (E-AC-3 JOC), ALAC, FLAC.
- HDR10, HLG, Dolby Vision P5 e P8.
- Sottotitoli WebVTT, IMSC1, CEA-608/708, tx3g.
- FairPlay, PiP, AirPlay, audio in background.

**Cosa NON può fare** (con AVPlayer)
- MKV, WebM, AVI, FLV, TS continuo IPTV.
- DTS, DTS-HD, TrueHD, MP2, MPEG-2, VC-1, H.264 10-bit. Opus non è in nessuna specifica Apple.
- SRT, ASS, PGS, VobSub, DVB.
- DASH, Widevine, PlayReady, ClearKey CENC.
- Header arbitrari (Referer, Authorization). Solo User-Agent (iOS 16+) e cookie.
- Dolby Vision P7.
- Con VLCKit si recuperano contenitori, codec audio e sottotitoli, ma senza DRM, senza segnalazione HDR/DV e senza AirPlay video.

**HTTP / CORS:** ATS blocca `http://`. `NSAllowsArbitraryLoadsForMedia` vale solo per AVFoundation, Apple la indica per media cifrati e chiede una giustificazione in App Review. Se presente, `NSAllowsArbitraryLoads` viene ignorata. L'alternativa è `NSExceptionDomains`. CORS non si applica. Su iOS esiste anche WKWebView come strada web, ma non è il motore scelto.

### tvOS

**Motore scelto:** AVPlayer con AVPlayerViewController. TVVLCKit è il motore opzionale.

**Perché:** come su iOS. In più, AVPlayerViewController applica il cambio di frequenza e di gamma dinamica ("Adatta contenuto") quando l'utente lo attiva.

**Cosa può fare:** come iOS. In più:
- Cambio automatico di frequenza e gamma dinamica, se l'utente attiva "Adatta contenuto" (spento di default).
- Atmos via Dolby MAT, da tvOS 12.
- PiP anche su tvOS.

**Cosa NON può fare:** come iOS. In più:
- Nessuna WKWebView, quindi niente hls.js, mpegts.js o Shaka.
- Nessun passthrough della sorgente. DTS e TrueHD non possono mai uscire in bitstream.
- Dolby Vision P8.4 non confermato (la scheda Apple TV elenca solo 8.1 e 5).
- AV1 solo sull'Apple TV 4K più recente.

**HTTP / CORS:** come iOS. I metadati Apple di `NSAllowsArbitraryLoadsForMedia` non elencano tvOS (probabile lacuna, non verificato).

### Samsung Tizen (TV 2018-2026, Tizen 4.0-10.0)

**Motore scelto:** Samsung AVPlay (`webapis.avplay`) in un'app web pacchettizzata (.wgt). Shaka, hls.js, mpegts.js e dash.js su `<video>` + MSE come strada secondaria.

**Perché:** AVPlay usa la pipeline hardware del TV e legge tutti i formati delle specifiche annuali Samsung, incluso il 4K/8K. I player MSE accettano solo fMP4/WebM e Samsung documenta un limite FHD per H.264 su MSE.

**Cosa può fare**
- MKV, MP4, TS, AVI, FLV, WebM.
- H.264, HEVC 10-bit, VP9, MPEG-2. AV1 dal 2020 (non su tutti i gruppi).
- AAC, MP3, AC-3, E-AC-3 (5.1), AC-4, MPEG-H, Opus.
- HLS, DASH, Smooth Streaming fino a 4K/8K. DVR live.
- SRT, SAMI, SMPTE-TT, WebVTT, CEA-608/708.
- Widevine L1 e PlayReady via `setDrm`.

**Cosa NON può fare**
- DTS e DTS-HD su nessun modello 2018-2026. TrueHD. FLAC dentro i video.
- H.264 10-bit. AV1 sui 2018-19 e su 20TV_BASIC2. VC-1/WMV dai modelli 2025 e su 24TV_BASIC4.
- Dolby Vision (fonte secondaria).
- H.264 4K tramite MSE.
- MKV, AVI, FLV tramite MSE.
- ASS, PGS, VobSub, DVB.
- Sottotitoli esterni da URL remoto: AVPlay accetta solo percorsi locali.
- Cambio traccia sottotitoli in DASH. Cambio traccia audio in DASH sui modelli 2018.
- Header arbitrari (solo COOKIE e USER_AGENT). Nessun proxy.
- Widevine L1 e trick play nel live.
- Velocità frazionarie (solo multipli interi).
- Riproduzione in background, PiP di sistema, Cast, AFR.

**HTTP / CORS:** HTTP è permesso, ma la rete è chiusa di default. Gli host vanno autorizzati con `<access origin>` / CSP in `config.xml`. AVPlay non dovrebbe essere soggetto a CORS (dedotto). I player MSE sì.

### LG webOS (4.x-26, Chromium 53-132)

**Motore scelto:** `<video>` sulla pipeline nativa webOS (con il JSON `mediaOption` di LG) per file, HLS e HDR. Librerie MSE per il resto: hls.js (HLS con controllo JS), mpegts.js (TS/FLV live), Shaka o dash.js (DASH e DRM EME).

**Perché:** l'elemento media HTML5 è l'unica strada che LG documenta per le app web. In hardware legge MKV/TS/MP4/AVI con HEVC, AV1, VP9, MPEG-2, Dolby. Le librerie MSE coprono ciò che il nativo non fa: DASH, TS live, LL-HLS, CEA-608, DVR con PDT, Widevine.

**Cosa può fare**
- MKV, MP4, TS, AVI, MPG/VOB, 3GP.
- H.264, HEVC 10-bit fino a 4K/8K, VP9 (in MKV), MPEG-2. AV1 dalla 5.0.
- AAC, MP3, MP2, AC-3, E-AC-3. DTS su alcuni anni. Opus in MKV dalla 24.
- HLS nativo (v7 dalla 5.0). HLS, DASH e TS live con le librerie MSE.
- HDR10, HLG e Dolby Vision P5/P8 sui modelli che li hanno (TS e MP4).
- WebVTT. Widevine via EME. PlayReady via servizio luna.

**Cosa NON può fare**
- H.264 10-bit. TrueHD. HDR10+.
- DTS sui modelli 2020-22 e 2025.
- ASS con stile, PGS, VobSub, DVB.
- Dolby Vision P7. DV in MKV non confermato.
- FairPlay.
- DASH nativo. TS live senza libreria MSE. MPEG-2 live via mpegts.js.
- Nell'HLS nativo: velocità diversa da 1.0, avanti/indietro veloce, PROGRAM-DATE-TIME, DATERANGE, playlist I-frame.
- Header o User-Agent personalizzati su `<video>` nativo.
- PiP e riproduzione in background.
- FLAC multicanale o dentro i video. Opus prima della 24. AV1 prima della 5.0 o in TS.
- Forzare il passthrough dall'app.

**HTTP / CORS:** HTTP e HTTPS sono permessi. LG dice che webOS "segue lo standard CORS". La soluzione è solo lato server (`Access-Control-Allow-Origin`). `<video src>` non ne ha bisogno, i player MSE sì. Un'app ospitata in HTTPS subisce il blocco mixed content. Un servizio JS pacchettizzato (Node) può fare richieste HTTP con header arbitrari.

### Hisense VIDAA

**Motore scelto:** Shaka Player upstream, senza patch, su `<video>` + MSE/EME per HLS e DASH. `<video src>` per i file progressivi.

**Perché:** le app VIDAA sono pagine HTML5 ospitate in un motore Chromium. Shaka ha un profilo dedicato (`lib/device/hisense.js`) che si attiva da solo con lo User-Agent "Hisense" o "VIDAA". È l'unico player web noto con una gestione esplicita di VIDAA.

**Cosa può fare**
- MP4/fMP4. H.264, AAC, MP3 (base di Chromium).
- HLS e DASH con Shaka. TS dentro HLS viene transmuxato da Shaka sul thread principale.
- WebVTT, SRT e TTML tramite Shaka. CEA-608/708 tramite Shaka.
- Widevine e PlayReady via EME (fonte secondaria).
- Cambio traccia audio e sottotitoli. Seek nella finestra DVR.

**Cosa NON può fare**
- Non esiste una tabella pubblica di codec, HDR o audio per modello. La guida ufficiale (PDF 2020) dà errore 404. Ogni decisione su codec, HDR o DTS richiede un probe a runtime.
- MediaCapabilities: Shaka lo considera non supportato su Hisense.
- MKV, AVI e altri contenitori non MSE con controllo di tracce e DRM.
- PGS, VobSub, DVB. ASS con stile.
- Dolby Vision, Atmos e DTS via web: non documentati.
- IPTV `http://` con player MSE da un'app ospitata in HTTPS.
- PiP, background, Cast.

**HTTP / CORS:** l'app è ospitata, quindi CORS vale per tutti i fetch dei player MSE. Da HTTPS, il `http://` è bloccato come mixed content (dedotto). Gli header vietati dal browser (Referer, Cookie, spesso User-Agent) non si possono impostare.

### Amazon Vega OS

**Motore scelto:** `@amazon-devices/react-native-w3cmedia` (Vega Media Player). URL mode per i file. Shaka in modalità MSE per HLS, DASH, Smooth Streaming e DRM. Shaka si costruisce dal pacchetto Amazon per Vega, con le patch Amazon applicate.

**Perché:** è l'API media che Amazon documenta. Amazon distribuisce un set di patch per Shaka con gli script di build, mentre chiede di modificare a mano hls.js e dash.js.

**Cosa può fare**
- URL mode: MP4, MOV, MKV, WebM, TS, AVI, FLV, Ogg, 3GPP, MP3, FLAC.
- H.264, HEVC 10-bit, AV1, VP9 fino a 4K60. MPEG-2 fino a 1080p60.
- AAC (anche xHE-AAC), MP3, MP2, Opus, Vorbis, FLAC, AC-3, E-AC-3, AC-4.
- HDR10, HDR10+, HLG.
- HLS, DASH, Smooth Streaming via Shaka. Widevine L1/L3 e PlayReady.
- Passthrough Dolby e DTS. WebVTT, TTML, CEA-608/708.

**Cosa NON può fare**
- Decodificare DTS/DTS-HD: solo passthrough HDMI.
- TrueHD, VC-1. Atmos non documentato.
- Velocità di riproduzione, loop, volume e muto (non supportati dal README).
- ASS con stile, stili CSS dei sottotitoli, PGS, VobSub, DVB. SRT non è un formato di piattaforma (lo legge Shaka).
- Più di una traccia CEA-708 nativa. Modalità roll-up.
- DRM sui file in URL mode.
- Streaming a bassa latenza a chunk e TS live stile mpegts.js (mancano Fetch `ReadableStream` e i worker).
- PiP, Cast. Il video si ferma in background (la superficie viene distrutta).
- hls.js o dash.js senza patch. Shaka upstream senza le patch Amazon.

**HTTP / CORS:** nessun documento sulla policy per `http://`, va provato sul dispositivo. CORS non dovrebbe applicarsi al fetch di React Native (dedotto). Gli header si impostano solo in modalità MSE, con i request filter di Shaka.

### Web: Chrome / Edge, Firefox, Safari

**Motore scelto:** `<video>` per i file progressivi. hls.js per HLS (Safari usa l'HLS nativo). mpegts.js per TS/FLV live. Shaka per DASH e DRM (dash.js come alternativa). Tutto su MSE o ManagedMediaSource.

**Perché:** i browser leggono un insieme ristretto di formati. Le librerie MSE coprono HLS, TS live, DASH, CEA-608 e DRM senza transcodifica.

**Cosa può fare**
- MP4 e WebM ovunque. MKV su Firefox 145+ (e, non documentato, in Chrome con `<video>`).
- H.264, VP9, AV1 (Safari solo su hardware recente). HEVC con decoder hardware o su Safari.
- AAC, MP3, Opus, FLAC. AC-3/E-AC-3 solo su Safari.
- HLS, LL-HLS, DASH, TS/FLV live (latenza sotto il secondo con mpegts.js).
- WebVTT, TTML, SRT (Shaka), CEA-608/708.
- Widevine (Chrome, Edge, Firefox), PlayReady (Edge su Windows), FairPlay (Safari), ClearKey.
- Velocità variabile, PiP (non su Firefox via JS), Cast su Chrome, AirPlay su Safari.

**Cosa NON può fare**
- AVI, VC-1, MPEG-2 (Safari forse sì), H.264 10-bit affidabile.
- DTS, DTS-HD, TrueHD, MP2.
- AC-3/E-AC-3 su Chrome, Firefox ed Electron (Edge non verificato).
- Passthrough audio: l'audio è sempre decodificato in PCM.
- MKV su Safari. MKV via MSE su Chrome.
- ASS con stile, PGS, VobSub, DVB.
- Dolby Vision fuori da Safari e da Chrome/Edge su Windows con flussi cifrati. DV P7. HDR10+ dinamico.
- Cambio di frequenza dello schermo.
- User-Agent e Referer personalizzati dal JavaScript della pagina.

**HTTP / CORS:** i player MSE richiedono CORS sul server dei media (più `Access-Control-Expose-Headers` per i Range). Una pagina `https` non può caricare media `http` (mixed content). `<video src>` funziona senza CORS.

### Desktop (Electron / Tauri + libmpv)

**Motore scelto:** Electron per avere lo stesso Chromium su tutti i sistemi operativi. libmpv incorporato come livello "legge tutto".

**Perché:** Electron abilita H.264/AAC/MP3 (`proprietary_codecs=true`). Tauri invece usa tre motori diversi (WebView2, WKWebView, WebKitGTK) con codec diversi. libmpv fa tutto ciò che il browser non fa, con opzioni documentate.

**Cosa può fare (mpv)**
- Tutti i contenitori e i codec di FFmpeg: MKV, AVI, TS, Hi10P, MPEG-2, VC-1, DTS, TrueHD.
- Passthrough con `--audio-spdif` (ac3, dts, dts-hd, eac3, truehd).
- ASS completo (libass), PGS, VobSub, DVB.
- Header, User-Agent, Referer e cookie personalizzati.
- HDR passthrough su Wayland, D3D11 e winvk con `--vo=gpu-next`.

**Cosa NON può fare**
- mpv e libVLC: nessun DRM, nessun PiP, nessun Cast.
- mpv non cambia la frequenza dello schermo da solo.
- `--audio-spdif=dsd` solo con wasapi.
- Electron upstream: nessun CDM Widevine (serve Castlabs ECS). AC-3/E-AC-3/DTS non abilitati.
- WebKitGTK (Tauri su Linux): niente HLS nativo, niente Widevine/PlayReady. I codec dipendono dai plugin GStreamer installati.

**HTTP / CORS:** mpv non è soggetto a CORS. `--http-proxy` funziona solo con proxy `http://` e non si usa per gli URL https. Electron può riscrivere header e User-Agent con `session.webRequest`. Licenza: mpv è GPL di default. Per restare LGPL serve la build con `-Dgpl=false`.

## 3. Controllo di coerenza tra piattaforme

Ho confrontato i report tra loro. Le differenze sotto sono spiegate. Dove serviva, la tabella sopra le normalizza.

**iOS e tvOS (stesso motore, risultati diversi):**
- AV1: dipende dal chip in entrambi. Su tvOS solo l'Apple TV 4K più recente lo elenca. Su iOS serve A17 Pro / M3 o successivi.
- H.264: il livello massimo in HLS è 5.2 su iOS e 5.1 su tvOS.
- Dolby Vision P8.4: la specifica HLS lo descrive, ma la scheda Apple TV elenca solo 8.1 e 5.
- AFR (frequenza e gamma dinamica): solo tvOS.
- WKWebView: solo iOS. Su tvOS nessuna strada web.
- `NSAllowsArbitraryLoadsForMedia`: i metadati Apple non elencano tvOS.
- Nessun codec risulta "sì" su tvOS e "no" su iOS.

**Safari e AVPlayer (stessa azienda, motori diversi):**
- VP9, WebM e Opus funzionano in Safari ma non in AVPlayer. Safari usa decoder e MSE propri di WebKit, non AVFoundation. Opus su Safari va comunque verificato.
- HDR10+: il report Web dice "nessun browser", il report Apple dice "dipende" per AVPlayer. Su Safari resta non verificato.

**Fire TV (Android) e Vega OS (stessa marca, sistemi diversi):**
- DTS: su Fire OS si decodifica con l'estensione FFmpeg di Media3. Su Vega c'è solo passthrough, perché il Vega Media Player non ha una strada di decodifica DTS.
- Velocità di riproduzione: parziale su Fire OS (non con bitstream), assente su Vega.

**Valori con significato diverso tra i report:**
- CORS: Android, iOS e Vega scrivono "no" per dire "nessuna restrizione". webOS e VIDAA scrivono "yes" per dire "CORS si applica". La tabella usa un solo significato (nota 18).
- Dolby Vision P8 su Android è "yes" nel report, ma senza decoder DV va solo come HDR10/HLG base. Tizen per lo stesso caso scrive "partial". Nella tabella entrambi sono marcati come dipendenti dal dispositivo o "no DV".
- AC-3 e DTS su Android sono "yes" nel report, ma solo con l'estensione FFmpeg compilata da noi. Senza estensione dipendono dal decoder del dispositivo o dal passthrough.
- AV1 nel report Web è "depends" per via di Safari. Su Chrome e Firefox è sì.
- MPEG-2 nel report Web è "no", ma MDN dice sì per Safari. Va provato.
- ASS su VIDAA è "partial" (renderer canvas esterno). Su webOS e Web è "no". La tabella usa ❌ per tutti, perché quel renderer non è un player standard.
- DASH: webOS è "partial" e VIDAA "yes", ma in entrambi passa solo da Shaka/dash.js su MSE. Il "yes" di VIDAA si basa su una copia non ufficiale della guida.

**Punti che toccano la regola del progetto:**
- Vega OS: Shaka funziona solo con il set di patch pubblicato da Amazon. Non sono patch nostre: è la build documentata dal produttore della piattaforma. Va comunque confermato che questo rispetta la regola. Le patch su hls.js e dash.js che Amazon chiede di fare a mano invece non rispettano la regola.
- Android: i branch ExoPlayer patchati da Amazon per Fire TV non si usano.
- Tizen: il WASM Player (`ElementaryMediaStreamSource`) è escluso, perché richiede il demux nell'app.

**Contrasti con `docs/research/engines.md`** (da correggere nel design):
- AVPlayer header: `engines.md` cita `AVURLAssetHTTPHeaderFieldsKey` come chiave documentata. Il report verificato dice che non è nella lista ufficiale. Solo User-Agent (iOS/tvOS 16+) e cookie sono documentati.
- AVPlay DRM: `engines.md` scrive `WIDEVINE_CLASSIC`. Il report usa `WIDEVINE_CDM` (Widevine Modular).
- Pacchetto Vega: `engines.md` scrive `@amazon-devices/react-native-w3c-media`. Il report usa `@amazon-devices/react-native-w3cmedia`.
- Shaka su Vega: `engines.md` chiede di verificare se si usa Shaka standard. Il report conferma che servono le patch Amazon.
- MPVKit: `engines.md` lo propone come motore opzionale su iOS/tvOS. Il report lo esclude dalla produzione (si dichiara "solo per imparare" e poco mantenuto).
- Tizen MSE: `engines.md` dice "MSE limitato a FHD" in generale. Samsung lo documenta solo per H.264. Per HEVC/VP9/AV1 in 4K su MSE non c'è documentazione.
- Vega FLV: `engines.md` dice "no FLV". L'URL mode elenca FLV per i file. Il live FLV non è documentato.

## 4. Celle non verificate

Queste celle non sono confermate da una fonte primaria (`verified: false` in `capabilities.json`). Vanno provate sul dispositivo prima di trattarle come certe. Totale: 187 celle su 499. A queste si aggiunge la riga "HTTP in chiaro" per mpv, che non ha una cella nel report.

### Android / Android TV / Fire TV (12)

| Area | Voce | Valore | Fonte |
|---|---|---|---|
| codec video | `vc1` | dipende | <https://github.com/androidx/media/blob/release/libraries/extractor/src/main/java/androidx/media3/extractor/mkv/MatroskaExtractor.java> |
| streaming | `mpegts-live` | parziale | <https://developer.android.com/media/media3/exoplayer/supported-formats> |
| uscita audio | `multichannel-pcm` | dipende | <https://developer.amazon.com/docs/fire-tv/dolby-integration-guidelines.html> |
| sottotitoli | `dvb` | sì | <https://github.com/androidx/media/blob/release/libraries/extractor/src/main/java/androidx/media3/extractor/ts/DefaultTsPayloadReaderFactory.java> |
| sottotitoli | `embedded` | sì | <https://developer.android.com/media/media3/exoplayer/supported-formats> |
| rete | `cors` | no | <https://developer.android.com/media/media3/exoplayer/network-stacks> |
| rete | `proxies` | sì | <https://developer.android.com/media/media3/exoplayer/network-stacks> |
| funzioni | `seek-live-dvr` | sì | <https://developer.android.com/media/media3/exoplayer/live-streaming> |
| funzioni | `speed` | parziale | <https://developer.android.com/media/media3/exoplayer/track-selection> |
| funzioni | `pip` | dipende | <https://developer.android.com/develop/ui/views/picture-in-picture> |
| funzioni | `background-playback` | sì | <https://developer.android.com/media/media3/session/background-playback> |
| funzioni | `cast-airplay` | parziale | <https://developer.android.com/media/media3/cast> |

### iOS / iPadOS / tvOS (28)

| Area | Voce | Valore | Fonte |
|---|---|---|---|
| contenitori | `mkv` | no | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| contenitori | `webm` | no | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| contenitori | `avi` | no | <https://github.com/videolan/vlckit> |
| contenitori | `flv` | no | <https://github.com/videolan/vlckit> |
| codec video | `h264-10bit` | no | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| codec video | `vp9` | parziale | <https://www.apple.com/apple-tv-4k/specs/> |
| codec audio | `dts-hd` | no | <https://ffmpeg.org/pipermail/ffmpeg-user/2020-February/047079.html> |
| codec audio | `truehd` | no | <https://www.apple.com/apple-tv-4k/specs/> |
| streaming | `http-progressive-range` | sì | <https://developer.apple.com/documentation/avfoundation/avurlasset> |
| streaming | `mpegts-live` | no | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| streaming | `dash` | no | <https://developer.apple.com/documentation/http-live-streaming> |
| uscita audio | `downmix` | sì | <https://support.apple.com/102218> |
| sottotitoli | `ass-styled` | no | <https://github.com/videolan/vlckit> |
| sottotitoli | `pgs` | no | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| sottotitoli | `vobsub` | no | <https://github.com/videolan/vlckit> |
| sottotitoli | `dvb` | no | <https://github.com/videolan/vlckit> |
| sottotitoli | `external-file` | parziale | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| sottotitoli | `embedded` | parziale | <https://developer.apple.com/documentation/avfoundation/avmediaselectiongroup> |
| DRM | `widevine` | no | <https://developer.apple.com/streaming/fps/> |
| DRM | `playready` | no | <https://developer.apple.com/streaming/fps/> |
| DRM | `clearkey` | parziale | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| rete | `cors` | no | <https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity> |
| rete | `proxies` | parziale | <https://developer.apple.com/documentation/avfoundation/avurlasset-initialization-options> |
| funzioni | `seek-live-dvr` | sì | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| funzioni | `speed` | sì | <https://developer.apple.com/documentation/avfoundation/avplayer> |
| funzioni | `background-playback` | sì | <https://developer.apple.com/documentation/avfoundation/configuring-your-app-for-media-playback> |
| funzioni | `cast-airplay` | sì | <https://developer.apple.com/documentation/avfoundation/avplayer> |
| limiti | `max-buffer` | parziale | <https://developer.apple.com/documentation/avfoundation/avplayeritem/preferredforwardbufferduration> |

### Samsung Tizen (20)

| Area | Voce | Valore | Fonte |
|---|---|---|---|
| codec audio | `eac3-atmos` | dipende | <https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2026-tv-video-specifications.html> |
| codec audio | `mp2` | parziale | <https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2026-tv-video-specifications.html> |
| streaming | `mpegts-live` | dipende | <https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html> |
| streaming | `low-latency` | dipende | <https://developer.samsung.com/smarttv/develop/specifications/general-specifications.html> |
| HDR | `hlg` | dipende | <https://developer.samsung.com/smarttv/develop/faq/specifications-and-feature-support.html> |
| HDR | `dolby-vision-p5` | no | <https://www.techradar.com/news/dolby-vision-on-samsung-tvs-why-isnt-it-supported> |
| HDR | `dolby-vision-p8` | parziale | <https://www.techradar.com/news/dolby-vision-on-samsung-tvs-why-isnt-it-supported> |
| HDR | `dolby-vision-p7` | parziale | <https://github.com/jellyfin/jellyfin-androidtv/issues/5316> |
| uscita audio | `multichannel-pcm` | dipende | <https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2026-tv-video-specifications.html> |
| uscita audio | `downmix` | sì | <https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avinfo-api.html> |
| rete | `http-cleartext` | sì | <https://developer.samsung.com/smarttv/develop/guides/fundamentals/configuring-tv-applications.html> |
| rete | `cors` | dipende | <https://developer.samsung.com/smarttv/develop/guides/fundamentals/configuring-tv-applications.html> |
| rete | `proxies` | no | <https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html> |
| rete | `packaged-vs-hosted` | dipende | <https://developer.samsung.com/smarttv/develop/faq/hosted-applications.html> |
| funzioni | `pip` | parziale | <https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html> |
| funzioni | `background-playback` | no | <https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html> |
| funzioni | `cast-airplay` | no | <https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html> |
| funzioni | `afr` | dipende | <https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2026-tv-video-specifications.html> |
| limiti | `max-buffer` | dipende | <https://developer.samsung.com/smarttv/develop/ai-tv-platform-standards/hw-resource-management.html> |
| limiti | `ui-resolution-and-engine` | dipende | <https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html> |

### LG webOS (20)

| Area | Voce | Valore | Fonte |
|---|---|---|---|
| codec audio | `eac3-atmos` | parziale | <https://webostv.developer.lge.com/develop/specifications/video-audio-260> |
| streaming | `low-latency` | parziale | <https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm> |
| HDR | `hdr10` | dipende | <https://www.lg.com/ca_en/support/product-help/CT20098005-1437128842789> |
| HDR | `hdr10+` | no | <https://www.lg.com/ph/tv-soundbars/oled-tvs/oled65b6psa/> |
| HDR | `hlg` | dipende | <https://www.lg.com/sg/tvs-soundbars/oled-evo/oled77g5psa> |
| uscita audio | `passthrough` | dipende | <https://webostv.developer.lge.com/develop/references/luna-service-introduction> |
| uscita audio | `multichannel-pcm` | dipende | <https://webostv.developer.lge.com/develop/specifications/video-audio-260> |
| uscita audio | `downmix` | sì | <https://webostv.developer.lge.com/develop/specifications/video-audio-260> |
| sottotitoli | `srt` | parziale | <https://webostv.developer.lge.com/develop/specifications/video-audio-260> |
| sottotitoli | `dvb` | no | <https://webostv.developer.lge.com/develop/specifications/video-audio-260> |
| sottotitoli | `cea-608/708` | parziale | <https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm> |
| sottotitoli | `external-file` | sì | <https://webostv.developer.lge.com/develop/specifications/video-audio-260> |
| sottotitoli | `embedded` | parziale | <https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm> |
| rete | `proxies` | dipende | <https://webostv.developer.lge.com/develop/guides/js-service-basics> |
| funzioni | `subtitle-switch` | parziale | <https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm> |
| funzioni | `pip` | no | <https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine> |
| funzioni | `background-playback` | no | <https://webostv.developer.lge.com/develop/guides/js-service-basics> |
| funzioni | `cast/airplay` | no | <https://webostv.developer.lge.com/develop/references/luna-service-introduction> |
| funzioni | `afr` | sì | <https://webostv.developer.lge.com/develop/specifications/video-audio-260> |
| limiti | `max-buffer/memory` | dipende | <https://github.com/xqq/mpegts.js/blob/master/README.md> |

### VIDAA e Vega OS (67)

| Area | Voce | Valore | Fonte |
|---|---|---|---|
| contenitori | `vidaa: mp4/mov` | sì | <https://github.com/shaka-project/shaka-player/blob/main/lib/device/hisense.js> |
| contenitori | `vidaa: mkv` | dipende | <https://github.com/Stremio/stremio-video/blob/master/src/VidaaVideo/VidaaVideo.js> |
| contenitori | `vidaa: webm` | dipende | <https://carteakey.dev/blog/alvidaa/alvidaa/> |
| contenitori | `vidaa: avi` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| contenitori | `vidaa: flv` | dipende | <https://github.com/xqq/mpegts.js> |
| codec video | `vega: h264 10-bit (Hi10P)` | no | <https://developer.amazon.com/docs/vega/2.0/media-player.html> |
| codec video | `vidaa: h264 8-bit` | sì | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| codec video | `vidaa: h264 10-bit` | no | <https://developer.mozilla.org/en-US/docs/Web/API/MediaSource/isTypeSupported_static> |
| codec video | `vidaa: hevc 8/10-bit` | dipende | <https://github.com/shaka-project/shaka-player/blob/main/lib/device/hisense.js> |
| codec video | `vidaa: av1` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| codec video | `vidaa: vp9` | dipende | <https://carteakey.dev/blog/alvidaa/alvidaa/> |
| codec video | `vidaa: mpeg2` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| codec video | `vidaa: vc1` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| codec audio | `vega: eac3-atmos` | dipende | <https://developer.amazon.com/docs/vega/2.0/media-capabilities.html> |
| codec audio | `vidaa: aac` | sì | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| codec audio | `vidaa: mp3` | sì | <https://developer.mozilla.org/en-US/docs/Web/Media/Formats/Audio_codecs> |
| codec audio | `vidaa: ac3/eac3` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| codec audio | `vidaa: eac3-atmos` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| codec audio | `vidaa: dts / dts-hd` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| codec audio | `vidaa: truehd` | no | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| codec audio | `vidaa: opus / flac` | dipende | <https://carteakey.dev/blog/alvidaa/alvidaa/> |
| codec audio | `vidaa: mp2` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| streaming | `vega: hls live` | sì | <https://developer.amazon.com/docs/vega/2.0/media-player-shaka-player.html> |
| streaming | `vega: mpegts-live over http` | dipende | <https://developer.amazon.com/docs/vega/2.0/mse-players.html> |
| streaming | `vidaa: http progressive (range)` | sì | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| streaming | `vidaa: hls vod` | sì | <https://www.scribd.com/document/825727528/WebApp-Development-Guide-for-VIDAA> |
| streaming | `vidaa: hls live` | sì | <https://github.com/shaka-project/shaka-player/blob/main/lib/device/hisense.js> |
| streaming | `vidaa: mpegts-live over http` | parziale | <https://github.com/xqq/mpegts.js> |
| streaming | `vidaa: dash` | sì | <https://www.scribd.com/document/825727528/WebApp-Development-Guide-for-VIDAA> |
| streaming | `vidaa: low-latency` | dipende | <https://github.com/shaka-project/shaka-player/blob/main/lib/device/hisense.js> |
| HDR | `vega: dolby-vision-p7` | no | <https://developer.amazon.com/docs/vega/2.0/media-player.html> |
| HDR | `vidaa: hdr10/hlg` | dipende | <https://github.com/shaka-project/shaka-player/blob/main/lib/device/hisense.js> |
| HDR | `vidaa: hdr10+` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| HDR | `vidaa: dolby-vision-p5/p8/p7` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| uscita audio | `vega: multichannel pcm` | dipende | <https://developer.amazon.com/docs/vega/2.0/media-capabilities.html> |
| uscita audio | `vega: downmix` | dipende | <https://developer.amazon.com/docs/vega/2.0/media-player.html> |
| uscita audio | `vidaa: passthrough (ARC/eARC)` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| uscita audio | `vidaa: multichannel pcm / downmix` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| sottotitoli | `vega: embedded (mkv/mp4 in URL mode)` | dipende | <https://developer.amazon.com/docs/vega/2.0/implement-closed-captions-vega.html> |
| sottotitoli | `vidaa: webvtt` | sì | <https://github.com/Stremio/stremio-video/blob/master/src/VidaaVideo/VidaaVideo.js> |
| sottotitoli | `vidaa: srt / ttml / external file` | sì | <https://shaka-player-demo.appspot.com/docs/api/tutorial-upgrade.html> |
| sottotitoli | `vidaa: ass-styled` | parziale | <https://github.com/Stremio/stremio-video/blob/master/src/withHTMLSubtitles/usesCanvasASS.js> |
| sottotitoli | `vidaa: pgs / vobsub / dvb` | no | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| sottotitoli | `vidaa: cea-608/708` | parziale | <https://github.com/shaka-project/shaka-player> |
| sottotitoli | `vidaa: embedded (native <video src>)` | dipende | <https://github.com/Stremio/stremio-video/blob/master/src/VidaaVideo/VidaaVideo.js> |
| DRM | `vega: clearkey` | dipende | <https://developer.amazon.com/docs/vega/2.0/media-player.html> |
| DRM | `vidaa: widevine` | sì | <https://www.scribd.com/document/825727528/WebApp-Development-Guide-for-VIDAA> |
| DRM | `vidaa: playready` | sì | <https://www.scribd.com/document/825727528/WebApp-Development-Guide-for-VIDAA> |
| DRM | `vidaa: fairplay` | no | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| DRM | `vidaa: clearkey` | dipende | <https://developer.mozilla.org/en-US/docs/Web/API/Navigator/requestMediaKeySystemAccess> |
| rete | `vega: http-cleartext` | dipende | <https://developer.amazon.com/docs/vega/2.0/media-player.html> |
| rete | `vega: cors` | no | <https://developer.amazon.com/docs/vega/2.0/mse-players.html> |
| rete | `vega: proxies` | parziale | <https://developer.amazon.com/docs/vega/2.0/network-proxy> |
| rete | `vidaa: http-cleartext` | parziale | <https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content> |
| rete | `vidaa: cors` | sì | <https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS> |
| rete | `vidaa: custom headers / user-agent` | parziale | <https://developer.mozilla.org/en-US/docs/Glossary/Forbidden_request_header> |
| rete | `vidaa: proxies` | no | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| funzioni | `vega: seek in live/dvr` | sì | <https://developer.amazon.com/docs/vega-api/2.0/README.amazon-devices_react-native-w3cmedia> |
| funzioni | `vega: pip` | no | <https://developer.amazon.com/docs/vega-api/2.0/README.amazon-devices_react-native-w3cmedia> |
| funzioni | `vega: cast/airplay` | no | <https://developer.amazon.com/docs/vega/2.0/media-player.html> |
| funzioni | `vega: afr` | dipende | <https://developer.amazon.com/docs/vega/2.0/media-player.html> |
| funzioni | `vidaa: multi-audio-track-switch` | sì | <https://github.com/Stremio/stremio-video/blob/master/src/VidaaVideo/VidaaVideo.js> |
| funzioni | `vidaa: subtitle-switch` | sì | <https://github.com/Stremio/stremio-video/blob/master/src/VidaaVideo/VidaaVideo.js> |
| funzioni | `vidaa: speed` | dipende | <https://github.com/Stremio/stremio-video/blob/master/src/VidaaVideo/VidaaVideo.js> |
| funzioni | `vidaa: pip / background-playback / cast` | no | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| funzioni | `vidaa: afr` | dipende | <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf> |
| limiti | `vidaa: memory` | dipende | <https://carteakey.dev/blog/alvidaa/alvidaa/> |

### Web e Desktop (40)

| Area | Voce | Valore | Fonte |
|---|---|---|---|
| contenitori | `chrome: mp4/mov` | sì | <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers> |
| contenitori | `safari: mp4/mov` | sì | <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers> |
| contenitori | `chrome: mkv` | parziale | <https://groups.google.com/a/mozilla.org/g/dev-platform/c/0ib0_yqiBmk> |
| contenitori | `safari: mkv` | no | <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers> |
| contenitori | `webm` | sì | <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Video_codecs> |
| contenitori | `avi` | no | <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers> |
| contenitori | `mpv: all containers` | sì | <https://mpv.io/manual/stable/> |
| codec video | `h264 10-bit (Hi10P)` | dipende | <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Video_codecs> |
| codec video | `vc1` | no | <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Video_codecs> |
| codec video | `mpv: all codecs` | sì | <https://mpv.io/manual/stable/> |
| codec audio | `safari: ac3, eac3` | sì | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| codec audio | `eac3-atmos` | dipende | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| codec audio | `mp2` | dipende | <https://github.com/xqq/mpegts.js> |
| streaming | `http progressive with range` | sì | <https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Range_requests> |
| streaming | `chrome/edge: native hls` | dipende | <https://status.mux.com/incidents/g4wcv5cm02sg> |
| streaming | `tauri-linux: hls` | dipende | <https://bugs.webkit.org/show_bug.cgi?id=227121> |
| streaming | `mpv: all streaming` | sì | <https://github.com/mpv-player/mpv/blob/master/DOCS/man/options.rst> |
| HDR | `chrome/edge/electron: hdr10, hlg` | dipende | <https://developer.mozilla.org/en-US/docs/Web/API/MediaCapabilities/decodingInfo> |
| HDR | `safari: hdr10, hlg` | sì | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| HDR | `firefox: hdr10, hlg` | dipende | <https://developer.mozilla.org/en-US/docs/Web/API/MediaCapabilities/decodingInfo> |
| HDR | `hdr10+` | no | <https://developer.mozilla.org/en-US/docs/Web/API/MediaCapabilities/decodingInfo> |
| HDR | `safari: dolby-vision-p5/p8` | sì | <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices> |
| HDR | `chrome/firefox: dolby-vision-p5/p8 (clear)` | parziale | <https://chromium.googlesource.com/chromium/src/+/main/media/media_options.gni> |
| HDR | `dolby-vision-p7` | no | <https://mpv.io/manual/stable/> |
| uscita audio | `multichannel pcm` | dipende | <https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Basic_concepts_behind_Web_Audio_API#up-mixing_and_down-mixing> |
| uscita audio | `downmix` | sì | <https://mpv.io/manual/stable/> |
| sottotitoli | `ass/ssa text (unstyled)` | parziale | <https://github.com/shaka-project/shaka-player/tree/main/lib/text> |
| sottotitoli | `ass-styled` | no | <https://github.com/shaka-project/shaka-player> |
| sottotitoli | `embedded (in-file)` | parziale | <https://github.com/xqq/mpegts.js> |
| DRM | `mpv: drm` | no | <https://mpv.io/manual/stable/> |
| rete | `browser: http-cleartext` | parziale | <https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content> |
| rete | `electron/tauri: http-cleartext` | dipende | <https://v2.tauri.app/reference/webview-versions/> |
| rete | `cors` | dipende | <https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS> |
| funzioni | `multi-audio-track-switch` | parziale | <https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/audioTracks> |
| funzioni | `speed` | sì | <https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/playbackRate> |
| funzioni | `pip` | dipende | <https://developer.mozilla.org/en-US/docs/Web/API/Picture-in-Picture_API> |
| funzioni | `background-playback` | dipende | <https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API> |
| funzioni | `cast/airplay` | dipende | <https://webkit.org/blog/14735/webkit-features-in-safari-17-1/> |
| limiti | `4k` | dipende | <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Video_codecs> |
| limiti | `mpv: license` | dipende | <https://github.com/mpv-player/mpv> |

## 5. Fonti

**Android / Android TV / Fire TV**

- <https://developer.android.com/media/media3/exoplayer/supported-formats>
- <https://github.com/androidx/media/blob/release/libraries/extractor/src/main/java/androidx/media3/extractor/mkv/MatroskaExtractor.java>
- <https://github.com/androidx/media/blob/release/RELEASENOTES.md>
- <https://developer.android.com/media/platform/supported-formats>
- <https://github.com/androidx/media/blob/release/libraries/decoder_ffmpeg/src/main/java/androidx/media3/decoder/ffmpeg/ExperimentalFfmpegVideoRenderer.java>
- <https://github.com/androidx/media/blob/release/libraries/exoplayer/src/main/java/androidx/media3/exoplayer/mediacodec/MediaCodecUtil.java>
- <https://developer.amazon.com/docs/fire-tv/dolby-integration-guidelines.html>
- <https://github.com/androidx/media/blob/release/libraries/extractor/src/main/java/androidx/media3/extractor/text/ssa/SsaParser.java>
- <https://github.com/androidx/media/blob/release/libraries/extractor/src/main/java/androidx/media3/extractor/ts/DefaultTsPayloadReaderFactory.java>
- <https://developer.android.com/privacy-and-security/security-config>
- <https://developer.android.com/media/media3/exoplayer/network-stacks>
- <https://docs.expo.dev/versions/latest/sdk/video/>
- <https://developer.android.com/media/media3/exoplayer/track-selection>
- <https://developer.android.com/media/media3/exoplayer/live-streaming>
- <https://developer.android.com/develop/ui/views/picture-in-picture>
- <https://developer.android.com/media/media3/session/background-playback>
- <https://developer.android.com/media/media3/cast>
- <https://developer.android.com/media/optimize/performance/frame-rate>
- <https://developer.android.com/training/tv/playback/memory>
- <https://github.com/androidx/media/blob/release/libraries/decoder_ffmpeg/README.md>

**iOS / iPadOS / tvOS**

- <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices>
- <https://github.com/videolan/vlckit>
- <https://www.apple.com/apple-tv-4k/specs/>
- <https://ffmpeg.org/pipermail/ffmpeg-user/2020-February/047079.html>
- <https://developer.apple.com/documentation/avfoundation/avurlasset>
- <https://developer.apple.com/documentation/http-live-streaming>
- <https://support.apple.com/102218>
- <https://developer.apple.com/documentation/avfoundation/avmediaselectiongroup>
- <https://developer.apple.com/streaming/fps/>
- <https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowsarbitraryloadsformedia>
- <https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity>
- <https://developer.apple.com/documentation/avfoundation/avurlasset-initialization-options>
- <https://developer.apple.com/documentation/avfoundation/avplayer>
- <https://developer.apple.com/documentation/avkit/adopting-picture-in-picture-in-a-standard-player>
- <https://developer.apple.com/documentation/avfoundation/configuring-your-app-for-media-playback>
- <https://support.apple.com/en-us/102277>
- <https://developer.apple.com/documentation/avfoundation/avplayeritem/preferredforwardbufferduration>

**Samsung Tizen**

- <https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2026-tv-video-specifications.html>
- <https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2018-tv-video-specifications.html>
- <https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2020-tv-video-specifications.html>
- <https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2024-tv-video-specifications.html>
- <https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html>
- <https://developer.samsung.com/smarttv/develop/specifications/general-specifications.html>
- <https://developer.samsung.com/smarttv/develop/faq/specifications-and-feature-support.html>
- <https://www.samsung.com/ca/support/tv-audio-video/hdr10plus-and-your-samsung-uhd-tv/>
- <https://www.techradar.com/news/dolby-vision-on-samsung-tvs-why-isnt-it-supported>
- <https://github.com/jellyfin/jellyfin-androidtv/issues/5316>
- <https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avinfo-api.html>
- <https://developer.samsung.com/smarttv/develop/guides/multimedia/subtitles.html>
- <https://developer.samsung.com/smarttv/develop/guides/fundamentals/configuring-tv-applications.html>
- <https://developer.samsung.com/smarttv/develop/faq/hosted-applications.html>
- <https://developer.samsung.com/smarttv/develop/ai-tv-platform-standards/hw-resource-management.html>
- <https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html>

**LG webOS**

- <https://webostv.developer.lge.com/develop/specifications/video-audio-260>
- <https://webostv.developer.lge.com/develop/specifications/video-audio-240>
- <https://webostv.developer.lge.com/develop/specifications/video-audio-50>
- <https://webostv.developer.lge.com/develop/specifications/video-audio-230>
- <https://github.com/xqq/mpegts.js/blob/master/README.md>
- <https://webostv.developer.lge.com/develop/specifications/video-audio-220>
- <https://www.techradar.com/televisions/lg-removes-dts-audio-from-its-2025-tvs-heres-what-that-means-in-practice>
- <https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm>
- <https://github.com/shaka-project/shaka-player/blob/main/README.md>
- <https://www.lg.com/ca_en/support/product-help/CT20098005-1437128842789>
- <https://www.lg.com/ph/tv-soundbars/oled-tvs/oled65b6psa/>
- <https://www.lg.com/sg/tvs-soundbars/oled-evo/oled77g5psa>
- <https://forum.webostv.developer.lge.com/t/dolby-vision-video-playback-via-media-player-app/1358>
- <https://webostv.developer.lge.com/develop/references/luna-service-introduction>
- <https://webostv.developer.lge.com/develop/guides/drm-content-playback>
- <https://webostv.developer.lge.com/faq/how-to-solve-the-problem-if-cors-occurs>
- <https://webostv.developer.lge.com/develop/guides/js-service-basics>
- <https://forum.webostv.developer.lge.com/t/video-multi-audio/24156>
- <https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine>
- <https://webostv.developer.lge.com/develop/guides/mediaoption-parameter>

**VIDAA e Vega OS**

- <https://developer.amazon.com/docs/vega/2.0/media-player.html>
- <https://developer.amazon.com/docs/vega/2.0/media-player-shaka-player.html>
- <https://github.com/shaka-project/shaka-player/blob/main/lib/device/hisense.js>
- <https://github.com/Stremio/stremio-video/blob/master/src/VidaaVideo/VidaaVideo.js>
- <https://carteakey.dev/blog/alvidaa/alvidaa/>
- <https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf>
- <https://github.com/xqq/mpegts.js>
- <https://developer.mozilla.org/en-US/docs/Web/API/MediaSource/isTypeSupported_static>
- <https://developer.amazon.com/docs/vega/2.0/media-capabilities.html>
- <https://developer.mozilla.org/en-US/docs/Web/Media/Formats/Audio_codecs>
- <https://developer.amazon.com/docs/vega-api/2.0/README.amazon-devices_react-native-w3cmedia>
- <https://developer.amazon.com/docs/vega/2.0/mse-players.html>
- <https://www.scribd.com/document/825727528/WebApp-Development-Guide-for-VIDAA>
- <https://developer.amazon.com/docs/vega/2.0/implement-closed-captions-vega.html>
- <https://shaka-player-demo.appspot.com/docs/api/tutorial-upgrade.html>
- <https://github.com/Stremio/stremio-video/blob/master/src/withHTMLSubtitles/usesCanvasASS.js>
- <https://github.com/shaka-project/shaka-player>
- <https://developer.mozilla.org/en-US/docs/Web/API/Navigator/requestMediaKeySystemAccess>
- <https://developer.amazon.com/docs/vega/2.0/network-proxy>
- <https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content>
- <https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS>
- <https://developer.mozilla.org/en-US/docs/Glossary/Forbidden_request_header>
- <https://developer.amazon.com/docs/vega/2.0/javascript-crash-memory.html>

**Web e Desktop**

- <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers>
- <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Video_codecs>
- <https://groups.google.com/a/mozilla.org/g/dev-platform/c/0ib0_yqiBmk>
- <https://www.firefox.com/firefox/145.0/releasenotes/>
- <https://github.com/shaka-project/shaka-player/blob/main/README.md>
- <https://github.com/xqq/mpegts.js>
- <https://mpv.io/manual/stable/>
- <https://v2.tauri.app/reference/webview-versions/>
- <https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Audio_codecs>
- <https://chromium.googlesource.com/chromium/src/+/main/media/media_options.gni>
- <https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices>
- <https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Range_requests>
- <https://github.com/video-dev/hls.js>
- <https://status.mux.com/incidents/g4wcv5cm02sg>
- <https://bugs.webkit.org/show_bug.cgi?id=227121>
- <https://github.com/xqq/mpegts.js/blob/master/docs/livestream.md>
- <https://github.com/shaka-project/shaka-player>
- <https://github.com/mpv-player/mpv/blob/master/DOCS/man/options.rst>
- <https://developer.mozilla.org/en-US/docs/Web/API/MediaCapabilities/decodingInfo>
- <https://chromium.googlesource.com/chromium/src/+/main/media/base/media_switches.cc>
- <https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Basic_concepts_behind_Web_Audio_API#up-mixing_and_down-mixing>
- <https://github.com/shaka-project/shaka-player/tree/main/lib/text>
- <https://github.com/electron/electron/blob/main/build/args/all.gn>
- <https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content>
- <https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS>
- <https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/audioTracks>
- <https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/playbackRate>
- <https://developer.mozilla.org/en-US/docs/Web/API/Picture-in-Picture_API>
- <https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API>
- <https://webkit.org/blog/14735/webkit-features-in-safari-17-1/>
- <https://github.com/mpv-player/mpv>
