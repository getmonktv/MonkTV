# Giudici, giro 2: "ogni pacchetto ed installazione ha solo ciò che può usare"

27-11-2026. Quattro giudici hanno valutato le proposte P1-P5 per il nuovo requisito, partendo dalle decisioni Q1-Q9 già approvate (DOMANDE-01.md):

- **Playback**: ingegnere di riproduzione media (MSE/EME, hls.js, Shaka, mpegts.js, Safari, runtime TV).
- **API**: progettista di API TypeScript, export dei pacchetti, bundler e Metro.
- **IPTV**: esperto di IPTV e smart TV (pacchetti Tizen/webOS/VIDAA, limiti di memoria e CPU).
- **Scettico**: maintainer scettico (regole dell'utente, YAGNI, costo di manutenzione).

Regola di consolidamento: una proposta passa se nessuno la respinge e la media è almeno 7, con le modifiche dei giudici incorporate. Se la media è sotto 7 ma i giudici convergono sulle stesse correzioni, passa solo la forma riscritta (come D2, D5 e D6 nel giro 1). All'utente vanno solo le scelte di prodotto vere.

In questo consolidamento ho ricontrollato su Context7 i punti che decidono la scelta:

- **Metro** (`/react/metro`, PackageExports.md e Configuration.md): un subpath che corrisponde a `"exports"` usa il file di destinazione esatto. Metro non applica le estensioni di piattaforma (`.native`, `.ios`, `.android`, `.web`). `unstable_enablePackageExports` è attivo di default da Metro 0.82. Ha ragione il giudice API: P4 com'era scritta non funziona.
- **@vitejs/plugin-legacy** (`/vitejs/vite`): con `renderModernChunks: false` produce solo chunk legacy (SystemJS, code splitting mantenuto, polyfill in base all'uso reale). Il README lo consiglia proprio per il protocollo `file:`, dove i chunk `type="module"` possono incontrare restrizioni CORS. È la strada documentata per i pacchetti TV.
- **hls.js README**: la build `light` non include audio alternativo, sottotitoli, EME (DRM), CMCD, Interstitials, trick-play I-frame, Media Capabilities, né HEVC e AC-3 dentro MPEG-2 TS.
- **hls.js API.md** (`preferManagedMediaSource`): con ManagedMediaSource hls.js si aggancia tramite un `<source>` figlio e imposta `disableRemotePlayback`. Per l'AirPlay si aggiunge un secondo `<source>` con l'URL HLS e si rimette `disableRemotePlayback = false` su `MEDIA_ATTACHED`. Al ritorno sul dispositivo locale servono di nuovo `attachMedia()` e `startLoad()`.
- **es-check** (`/yowainwright/es-check`): ha `--module`, `--checkFeatures`, `--allowList`, `--checkBrowser` con `--browserslistQuery`.

Ho anche verificato nel repo i fatti citati dai giudici:

- `packages/player-web/src/probe.ts:3` importa staticamente `WEB_CAPABILITIES` da `@monktv/player-core/caps/web`.
- I due `package.json` dichiarano `"license": "UNLICENSED"`.
- `tsdown.config.ts` di core e web, e `apps/demo/vite.config.ts`, hanno target `es2020`.
- Il core esporta solo `./caps/web`.
- La regex `PEER` di `tests/no-peer-imports.mjs` copre solo hls.js, shaka-player e mpegts.js.

## 1. Come fanno gli altri

| Peer | Come separa per piattaforma | Ogni installazione ha solo ciò che usa? | Evidenza |
|---|---|---|---|
| Stremio (stremio-video + stremio-web) | Un solo bundle. `selectVideoImplementation` sceglie il wrapper a runtime in base a `commandArgs.platform`, ma importa staticamente con `require` tutti i wrapper: Chromecast, Shell, HTML, Tizen, Titan, Vidaa, WebOs e i due YouTube. `hls.js` è statico dentro HTMLVideo. | No. Tutti i wrapper finiscono nel bundle, quindi anche su Tizen c'è il codice per webOS, Vidaa e Chromecast. | stremio-video/src/StremioVideo/selectVideoImplementation.js:1-12 e 39-69; stremio-video/src/HTMLVideo/HTMLVideo.js:2; stremio-web/webpack.config.js:39-42 (solo gli entry `main` e `worker`); stremio-web/src/routes/Player/useVideo.js:4 |
| Jellyfin (jellyfin-web + jellyfin-tizen/webos) | Un solo `dist` web. I plugin si caricano con `import()` dinamico, e così anche gli engine e i sottotitoli: `hls.js`, `flv.js`, `libass-wasm`, `libbitsub`. Webpack usa `splitChunks` con un chunk per ogni pacchetto di `node_modules`. Il wrapper Tizen copia l'intero `dist` di jellyfin-web e scarta solo i font `.woff2` non usati. Il wrapper webOS è minimo e passa il controllo alla web UI ospitata sul server. | Parziale. Gli engine arrivano lazy, quindi a runtime si scarica solo ciò che serve. Il pacchetto `.wgt` però contiene tutti i chunk. | jellyfin-web/src/plugins/htmlVideoPlayer/plugin.js:122, 511, 527, 1398; jellyfin-web/src/components/pluginManager.js:97; jellyfin-web/webpack.common.js:126 e 143-160; jellyfin-tizen/gulpfile.babel.js:10-24 e 41-56; jellyfin-webos/README.md:3 e 68 |
| ARVIO web (Next.js) | `deviceClass.ts` serve solo a classi CSS e layout (`is-tv`, `is-xbox`, `no-hover`), non alla scelta del codice. Gli engine si caricano con `import()` dinamico solo quando servono: `hls.js`, `dashjs`, `mpegts.js`, `mediabunny`, e i codec ac3/dts/aac in un worker. Schermate e player passano da `next/dynamic`, con un warmup a parte. | Parziale. C'è un solo build per tutti, ma gli engine sono lazy. | arvio/repo/web/lib/deviceClass.ts:1-33; web/lib/player.ts:273, 386, 484; web/lib/remux.worker.ts:143, 146, 199; web/components/shell/AppShell.tsx:67-78 e 92-93 |
| Vibo (tv.viboplayer.com) | Un solo `app.js` (circa 695 kB). Mappa gli engine così: `{hls:{src:"./vendor/hls.light.min.js"}, mpegts:{src:"./vendor/mpegts.js"}}`. Li carica con `createElement("script")` solo se servono, dopo aver provato `canPlayType`/MSE. Anche `fflate` e l'`epg-worker` sono lazy. | Parziale. Gli engine sono lazy, ma il core è uno solo per TV e browser. | peers/vibo/app.js:10 (tabella `bg` + script loader) e 31, 35, 37; vibo/index.html:19 |
| OwnTV (Android) | La dimensione `abi` ha due flavor: `standard` (arm64-v8a + armeabi-v7a) e `x86_64`. | Sì, a livello di ABI. | owntv/app/build.gradle.kts:105-114 |
| StreamVault (Android) | Usa `abiFilters` solo ARM (arm64 + v7a). Un ABI extra si aggiunge con `-PcompatAbi`. Non ci sono split. | Parziale: solo ARM. | streamvault/app/build.gradle.kts:99-104 |
| Nuvio (KMP Android) | Usa `splits.abi` per creare un APK per ogni ABI, con `isUniversalApk=false`. I flavor sono `full` e `playstore`. Le `jniLibs` native sono solo nel flavor `full`. | Sì: un APK per ABI e i moduli nativi solo dove servono. | nuvio/androidApp/build.gradle.kts:79-91 e 116-122 |
| ARVIO (Android) | Flavor `play` e `sideload` con feature flag in `BuildConfig` (plugin, self-update, YouTube). `abiFilters` è ARM di default, x86 opzionale. | Parziale. I flag sono booleani: il codice disattivato si toglie solo se R8 elimina i rami morti. | arvio/repo/app/build.gradle.kts:68, 114-123, 142-160 |

Tutto viene dai cloni locali, letti in sola lettura.

Cosa ne ricaviamo:

1. Nessun peer web fa build separate per piattaforma. Stremio impacchetta tutto. Jellyfin, ARVIO e Vibo caricano gli engine lazy, ma installano lo stesso artefatto ovunque, quindi il `.wgt` contiene codice che sul televisore non serve.
2. La riduzione per installazione la fanno solo le app native: flavor e split per ABI (OwnTV, Nuvio) e moduli nativi solo nel flavor che li usa (Nuvio `full`).
3. Per fare meglio dei peer bastano due cose. La prima è un subpath per ogni engine che carica la sua libreria con `import()` (come Jellyfin e ARVIO). La seconda è un preset per ogni target pacchettizzato, così il `.wgt` e l'`.ipk` contengono solo i chunk che quel preset può raggiungere. È il principio dei flavor Android applicato al web.

## 2. Tabella dei voti

Voti da 0 a 10. Nessun giudice ha respinto una proposta.

| ID | Proposta | Playback | API | IPTV | Scettico | Media | Esito |
|---|---|---|---|---|---|---|---|
| P1 | Granularità: core senza dipendenze, subpath per adapter, librerie come peer opzionali | 8 | 8 | 8 | 8 | 8,0 | approvata con modifiche |
| P2 | Preset per piattaforma | 6 | 6 | 7 | 5 | 6,0 | **non approvata come scritta**; passa la forma riscritta |
| P3 | Tabelle di capability separate per piattaforma | 8 | 8 | 8 | 9 | 8,25 | approvata con modifiche |
| P4 | React Native con estensioni di piattaforma Metro e VLC tramite config plugin | 7 | 4 | 7 | 4 | 5,5 | **respinta come scritta**, rinviata alla fase 2; ora valgono solo due invarianti |
| P5 | Controlli in CI: size-limit, librerie vietate, es-check per preset | 8 | 8 | 8 | 7 | 7,75 | approvata con modifiche |

Un problema scoperto dallo Scettico viene prima di tutto il resto. **Q9 è già violata oggi.** Il chunk principale della demo pesa 29,0 kB gzip, oltre il limite di 20 kB, perché `probe.ts` importa staticamente la tabella `caps/web` (102 kB di sorgente). Va corretto prima di lavorare ai preset (vedi P3).

## 3. Decisioni finali

### P1. Granularità (8,0, approvata con modifiche)

Esiste già in buona parte. hls.js, shaka-player e mpegts.js sono peer opzionali, ogni engine ha il suo subpath, gli adapter caricano la libreria con `import()` e c'è `sideEffects: false`.

Decisione:

- Il core resta senza dipendenze e senza conoscenza delle piattaforme. Le piattaforme vivono solo nelle tabelle caps e nei preset.
- Se manca un peer, `import()` fallisce. Quel rifiuto diventa l'errore tipizzato già previsto in `api.ts`, `ENGINE_NOT_INSTALLED`, con il nome del pacchetto mancante nei dettagli. Niente errori grezzi di risoluzione dei moduli.
- **jassub** non è un peer di `@monktv/player-web`. È una dipendenza normale di `@monktv/player-subs-ass` (Q4), così il codice LGPL e il suo avviso stanno solo in quel pacchetto.
- **media-captions** entra solo se supera la verifica di Q2. In quel caso è un peer opzionale di `@monktv/player-web` con il subpath `./subs/srt`, caricato con `import()` solo quando arriva un sidecar SRT o ASS. Se manca, l'errore è tipizzato.
- `tests/no-peer-imports.mjs` copre anche media-captions e jassub, e verifica che `.` e `./probe` non citino nessun peer.
- La licenza diventa MIT in tutti i `package.json` (Q3), con `THIRD_PARTY_NOTICES`.
- Il README e un test sugli export riportano la matrice subpath → peer richiesto → codice d'errore.

Cosa copre la garanzia, scritto nel README: il **bundle finale** e le **librerie di terze parti installate** contengono solo ciò che serve. Il tarball npm di `@monktv/player-web` contiene però tutti gli adapter, pochi kB che finiscono nel bundle solo se importati. Il requisito alla lettera ("ogni installazione") non si può soddisfare a livello di tarball senza un pacchetto per adapter, e non conviene.

Disaccordo: dove mettere media-captions.

- Playback e IPTV: peer opzionale.
- API e Scettico: dipendenza normale di un subpath o di un pacchetto separato, perché un peer dimenticato degrada i sottotitoli senza dirlo.

Decisione: peer opzionale con errore tipizzato. È l'unica delle due opzioni che rispetta il nuovo requisito anche a livello di `npm install`, e l'errore tipizzato toglie l'obiezione del degrado silenzioso. È una scelta tecnica, non va all'utente.

### P2. Preset per piattaforma (6,0, passa la forma riscritta)

Così com'era scritta, la proposta aveva quattro errori:

- Sei preset sono troppi.
- Il preset `safari` non ha senso per un sito: senza server, un solo URL serve ogni browser, quindi servirebbe lo sniffing dello user agent.
- Importare staticamente le librerie (non gli adapter) farebbe parsare hls.js e mpegts.js all'avvio sulle TV lente, e romperebbe Q9.
- L'esempio "tizen senza shaka" era scritto a mano, contro la tabella caps: Tizen 2020+ ha MSE ed EME.

I quattro giudici convergono su questa forma:

- **Preset v1: `web`, `tizen`, `webos`.**
  - `auto` e `browser` diventano un solo preset, `web`, per il web aperto (browser evergreen, Safari ed Electron).
  - Il preset `safari` sparisce. "Nativo prima" su Safari (Q8) è un dato di `engineOrder` dentro `caps/web`.
  - `electron` coincide con `web`.
  - `vidaa` resta fuori: non è tra i target approvati in Q1 e non ci sono dati verificati su dispositivo.
- **Un preset contiene esattamente tre cose**: una tabella caps (P3), un `engineOrder` preso dalla tabella e una lista di adapter. Ogni preset è un piccolo modulo esposto come subpath, `@monktv/player-web/presets/<p>`.
- **Il preset importa staticamente solo gli adapter**, che pesano al massimo 5 kB l'uno. Gli adapter tengono `import()` della libreria. Il bundler genera chunk solo per le librerie che il preset può raggiungere.
- **Sottoinsiemi**: un'app che vuole meno engine non importa il preset. Importa la tabella da `@monktv/player-core/caps/<p>` e solo gli adapter che usa. Questa è anche la via di fuga per aggiungere un engine senza fare il fork di un preset. Lo scenario di Q9 ("solo `<video>`") segue questa strada.
- **Build TV**: le app Tizen e webOS si caricano da un'origine `file://` o comunque di app. La ricetta documentata è `@vitejs/plugin-legacy` con `renderModernChunks: false` e target `chrome 68`. Produce chunk SystemJS caricati con script classici, mantiene il code splitting (le librerie restano lazy, quindi la RAM si spende solo per l'engine usato) e aggiunge i polyfill in base all'uso reale. Il README del plugin cita proprio il caso `file:`. Prima di dichiarare supportata una TV serve comunque uno smoke test sul dispositivo (domanda 2). I chunk ESM nativi su TV sono ammessi solo dopo un test sul dispositivo che li dimostri funzionanti, con l'esito registrato in `capabilities.json`.
- Il preset `web` resta ESM con chunk lazy.
- Il README spiega che un'app pacchettizzata fa un build per ogni target e che il web aperto usa sempre `web`. Un controllo in CI vieta di importare `presets/web` nei fixture `tizen` e `webos`.
- **hls.js**: i preset usano la build completa. La `light` non ha audio alternativo, sottotitoli, EME, né AC-3 e HEVC dentro TS (hls.js README), e nell'IPTV servono. `engines/hlsjs-light` e `engines/shaka-dash` restano come adapter opzionali per i sottoinsiemi.

Contenuto dei preset:

| Preset | Adapter | `engineOrder` |
|---|---|---|
| `web` | html-video, hlsjs, shaka, mpegts | Da `caps/web`. Nativo prima solo dove esiste `canPlayType('application/vnd.apple.mpegurl') && 'ManagedMediaSource' in window`, oppure dove non c'è MSE né MMS (iOS 15-17.0). |
| `tizen` | html-video, hlsjs, mpegts (Shaka: domanda 1) | Da `caps/tizen`, nativo prima (Q8). |
| `webos` | html-video, hlsjs, mpegts (Shaka: domanda 1) | Da `caps/webos`, nativo prima (Q8). |

Disaccordi:

- **Shaka sulle TV.** Playback vuole includerla: Tizen 2020+ ha MSE ed EME, e Shaka è il motore standard per DASH e DRM. IPTV e Scettico vogliono lasciarla fuori finché DASH e DRM non sono in scope, e API la mette tra le librerie vietate. Dipende da cosa deve riprodurre il prodotto sulle TV, quindi è la **domanda 1**.
- **ESM o script classici sulle TV.** Playback dà per scontato che i chunk locali funzionino. API e IPTV chiedono un test sul dispositivo. Vince la prudenza, perché la ricetta legacy è documentata proprio per `file:`.

### P3. Tabelle caps per piattaforma (8,25, approvata con modifiche)

È la proposta più utile: la sola tabella web è ciò che oggi rompe Q9.

- `scripts/gen-caps.ts` (`gen:caps`) genera `packages/player-core/src/caps/{web,tizen,webos}.ts` dall'unica fonte, `docs/capabilities/capabilities.json`. La CI fallisce se i file generati non coincidono con quelli committati.
- Le tabelle sono dati puri (`as const`, nessun effetto collaterale) e compatti. Una base comune va in un modulo condiviso.
- Ogni voce ha un campo `confidence`: `spec`, `probed` o `device-verified`. Il probe a runtime ha la precedenza su un dato statico.
- Ogni tabella include l'`engineOrder` di default (Q8: nativo prima su tizen e webos) e i dati sull'origine e sul mixed content che servono a Q7 (origine pacchettizzata, policy applicata).
- **Correzione per Q9**: né `probe.ts` né la root di `@monktv/player-web` importano più una tabella. `createPlayer` e il probe ricevono la tabella dal preset o dall'app.
- Il core esporta `./caps/web`, `./caps/tizen` e `./caps/webos`. Ognuno ha la sua voce size-limit, al massimo 6 kB gzip come l'attuale `caps/web`.

### P4. React Native (5,5, respinta come scritta, rinviata alla fase 2)

Metro non applica le estensioni di piattaforma ai subpath che corrispondono a `"exports"` (verificato su Context7), e i nostri pacchetti usano `"exports"`. Il piano com'era scritto non funzionerebbe. React Native è comunque fase 2 (Q6).

Ora si fissano solo due invarianti:

1. `@monktv/player-core` non importa nulla del DOM. Il suo tsconfig compila senza la lib `dom`.
2. Nessun file contiene rami `Platform.OS` a runtime per scegliere codice web o nativo.

Direzione per la fase 2, solo registrata:

- Pacchetti separati: `@monktv/player-native` e `@monktv/player-engine-vlc` con il suo config plugin Expo. Installarlo equivale ad attivare il flag, come i moduli nativi presenti solo nel flavor `full` di Nuvio.
- Dove serve, condizioni di export `react-native` e `browser`.
- `.ios.ts` e `.android.ts` vanno bene solo all'interno del pacchetto nativo.
- Split per ABI, o AAB, per le build Android.
- Prima di VLC servono una verifica di manutenzione e licenza (LGPL/GPL) e la compatibilità con Expo.

Disaccordo: Playback e IPTV avevano dato per buone le estensioni Metro. La documentazione dà ragione ad API e Scettico.

### P5. Controlli in CI (7,75, approvata con modifiche)

- **Fixture**: `fixtures/apps/{web,web-video-only,tizen,webos}/`, minime app Vite. Ognuna importa un preset; `web-video-only` importa solo `caps/web` e l'adapter html-video. Le build hanno sourcemap. Il build target di demo, fixture e tsdown passa da `es2020` a Q1 (vedi build spec).
- **Contenuto**: uno script senza plugin di bundler, `tests/preset-contents.mjs`, legge i `sources` di tutte le sourcemap e ricava i pacchetti `node_modules/<pkg>/` presenti. Li confronta con una allow-list e una deny-list generate dalle tabelle caps e dalle definizioni dei preset, non scritte a mano. Esempi:
  - `tizen` e `webos`: niente jassub, niente feature pip o airplay, nessuna tabella di altre piattaforme. Shaka dipende dalla domanda 1.
  - `web-video-only`: nessuna libreria MSE.
- **Sintassi**:
  - Fixture TV: `es-check es2017 --checkFeatures` su tutti i chunk, anche quelli di terze parti. I chunk legacy non contengono `import()`.
  - Fixture web: `es-check --checkBrowser --module --checkFeatures` con la browserslist del web. Se es-check non riesce a parsare `import()` a quel livello, si ripiega su `es2020 --module --checkFeatures`, annotandolo.
- **API a runtime**: es-check controlla solo la sintassi. Sul nostro codice gira `eslint-plugin-compat` con browserslist `chrome >= 68, safari >= 15`. Sulle TV i polyfill li inserisce plugin-legacy in base all'uso. Il supporto TV è dichiarato solo dopo uno smoke test della build sul dispositivo (domanda 2).
- **Budget size-limit**:
  - ogni adapter al massimo 5 kB gzip, libreria esclusa (Q9);
  - ogni tabella caps al massimo 6 kB gzip;
  - la fixture `web-video-only` al massimo 20 kB gzip in tutto (Q9), misurata sul build e non su `dist`;
  - per ogni preset, un report delle dimensioni dei chunk delle librerie (gzip e minificate). Sulle TV conta il JS parsato, non il gzip.

## 4. Rischi trasversali (decisi, non vanno all'utente)

- **Q1**: il dist delle nostre librerie è già abbassato al target. Un consumer che non transpila `node_modules` non deve fare nulla.
- **Q2**: la verifica di media-captions è un cancello. Si controllano l'ultima pubblicazione npm, l'attività del repo, le issue aperte, i download e se il suo dist si parsa al target. Se fallisce, restano solo i WebVTT, e un sidecar ASS senza `subs-ass` dà l'errore tipizzato `SUBTITLE_FORMAT_UNSUPPORTED`, perché manca il parser per la resa in testo semplice. Q2 e Q4 sono legate.
- **Q4**: worker e WASM di JASSUB restano file separati, non modificati e sostituibili, passati con `workerUrl` e `wasmUrl`, con avviso LGPL e link ai sorgenti. Si attiva solo se ci sono OffscreenCanvas e WebAssembly, altrimenti si ripiega sul testo. I preset TV non lo referenziano proprio.
- **Q5**: fullscreen, Media Session, PiP e AirPlay sono subpath separati (`./features/*`), rilevati per feature. AirPlay si rileva con `WebKitPlaybackTargetAvailabilityEvent`. Con hls.js su Safari vale la procedura di hls.js API.md (`preferManagedMediaSource`, `<source>` alternativo, `disableRemotePlayback = false`, nuovo aggancio dopo `MEDIA_DETACHED`).
- **Q6**: la demo costruisce il preset `web`, con `base` per branch letta dall'ambiente. Nessun deploy. Le sorgenti su localhost sono marcate come solo test, perché da una pagina https sarebbero mixed content.
- **Q7**: la decisione N15 del giro 1 è chiusa da Q7 (app pacchettizzate). Il report dice con certezza **se** una richiesta è mixed content: lo ricava da `isSecureContext`, dal protocollo dell'origine e dallo schema dell'URL del media. L'esito (bloccato, aggiornato a https, permesso) lo prende dalla policy della tabella caps del runtime, nomina la policy e dichiara la sua `confidence`. Non tira a indovinare.
- **Q8**: nativo prima con fallback automatico a hls.js se il nativo fallisce, oppure se servono più tracce audio e il nativo non espone `audioTracks`.

## 5. Domande per l'utente

### Domanda 1. Sulle TV (Tizen e webOS) la v1 deve riprodurre DASH e/o DRM?

Come fanno gli altri:

- **Stremio**: nel wrapper HTML ha solo hls.js, importato staticamente (HTMLVideo.js:2). Nella tabella non c'è Shaka.
- **Jellyfin**: sulle TV carica lazy hls.js e flv.js (plugin.js:122, 511, 527). Niente Shaka né dash.js.
- **ARVIO web**: carica lazy `dashjs` per il DASH (player.ts), ma non pubblica un pacchetto TV dedicato.
- **Vibo**: sulle TV usa solo `hls.light` e `mpegts.js` (app.js:10).

Nessun peer della tabella porta Shaka sulle TV. Le sorgenti IPTV (Xtream/M3U) sono quasi sempre HLS o TS.

Opzioni:

- **A (proposta)**: niente Shaka nei preset `tizen` e `webos` per la v1. Un'app che ne ha bisogno la aggiunge con la via dei sottoinsiemi: tabella caps più l'adapter `engines/shaka`. Il pacchetto TV resta più piccolo.
- **B**: Shaka nei preset TV da subito, lazy, per DASH e DRM (Widevine/PlayReady via EME), da testare sul dispositivo.

### Domanda 2. Per i test sulle TV abbiamo televisori veri o usiamo gli emulatori?

Come fanno gli altri: nei cloni ci sono solo gli script di pacchettizzazione (jellyfin-tizen/gulpfile.babel.js:10-24 e 41-56, jellyfin-webos/README.md:3 e 68). La tabella non dice come i peer testano sui dispositivi.

Diversi cancelli dipendono da questa risposta: il caricamento dei chunk dall'origine pacchettizzata, mpegts.js su MSE di Tizen 2020, lo smoke test di memoria, la policy sul mixed content e il passaggio della `confidence` a `device-verified`.

Opzioni:

- **A (proposta)**: almeno un Samsung 2020+ e un LG webOS 5+ veri per lo smoke test prima di ogni rilascio TV, e gli emulatori di Tizen Studio e del webOS SDK nello sviluppo di tutti i giorni.
- **B**: solo emulatori. Il supporto TV resta "best effort" e nessuna voce caps arriva a `device-verified`.
