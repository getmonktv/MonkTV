# Giudici, giro 1: decisioni D1-D8 del pacchetto @monktv/player

27-11-2026. Quattro giudici hanno valutato le decisioni D1-D8 su `api.ts` ed `engines.md`:

- **Playback**: ingegnere di riproduzione media (MSE/EME, hls.js, Shaka, mpegts.js, runtime TV).
- **API**: progettista di API TypeScript e React/React Native.
- **IPTV**: esperto di IPTV e smart TV (Xtream/M3U, Tizen, webOS, VIDAA).
- **Scettico**: maintainer scettico, a caccia di YAGNI e di trucchi.

Tutti hanno controllato le librerie su Context7. In questo consolidamento ho ricontrollato su Context7 i punti che decidono la scelta:

- **hls.js README**: il test `canPlayType('application/vnd.apple.mpegurl')` risponde "maybe" anche su Chrome, che può poi fallire sull'HLS nativo (la nota cita Chrome 147). L'avvio con il nativo per primo usa `canPlayType && 'ManagedMediaSource' in window`. Il setup consigliato chiama `Hls.isSupported()` per primo.
- **hls.js API.md**: `xhrSetup` può restituire una Promise. `fetchSetup` restituisce una nuova `Request`, quindi può cambiare l'URL.
- **mpegts.js api.md**: `type: 'mpegts'` accetta `isLive` true o false. `config.headers` è statico. Esistono `reuseRedirectedURL` e `liveSync`. Il README elenca tra i TODO "MPEG2-TS static file playback (seeking is not supported now)".
- **Shaka README**: le build distribuite sono `shaka-player.compiled.js`, `shaka-player.dash.js`, `shaka-player.hls.js`, `shaka-player.ui.js` e `shaka-player.experimental.js`.

## 1. Tabella dei voti

Voti da 0 a 10. Tutti e quattro i giudici hanno votato **approva con modifiche** su ogni decisione. Nessuno ha respinto.

| ID | Decisione | Playback | API | IPTV | Scettico | Media | Esito |
|---|---|---|---|---|---|---|---|
| D1 | Solo player, con hook per i plugin | 8 | 8 | 8 | 8 | 8,0 | approvata con modifiche |
| D2 | `PlayerSource.hints` stile Stremio | 6 | 6 | 6 | 6 | 6,0 | approvata **solo nella forma riscritta** |
| D3 | `canPlay()` con verdetto yes/no/maybe | 8 | 7 | 7 | 8 | 7,5 | approvata con modifiche |
| D4 | Errori pensati per il failover | 8 | 7 | 7 | 6 | 7,0 | approvata con modifiche |
| D5 | Ordine di selezione del motore web | 6 | 6 | 5 | 6 | 5,75 | approvata **solo nella forma riscritta** |
| D6 | Librerie e caricamento lazy | 7 | 6 | 7 | 6 | 6,5 | approvata **solo nella forma riscritta** |
| D7 | Monorepo core / web / react / native | 8 | 7 | 8 | 7 | 7,5 | approvata con modifiche |
| D8 | Test con Playwright e stream ffmpeg | 7 | 6 | 7 | 7 | 6,75 | approvata con modifiche |

D2, D5, D6 e D8 non arrivano a 7 nella forma originale. I quattro giudici però propongono le stesse correzioni, quindi passa la versione riscritta qui sotto, non il testo di partenza. In particolare:

- **D5**: la regola dell'HLS nativo, così com'era scritta, è sbagliata. Manderebbe Chrome all'HLS nativo.
- **D6**: la coppia "peer opzionale + `import()` interno" rompe la build con Metro, webpack e Vite.

## 2. Decisioni finali

### D1. Pacchetto solo player
Il pacchetto fa solo da player. Il resto vive nei plugin o nell'app:

- risoluzione delle sorgenti e scelta della sorgente successiva;
- cataloghi e debrid;
- ricerca dei sottotitoli.

Divisione dei compiti, scritta nel README:

| Chi | Cosa fa |
|---|---|
| Player | Recupera **la stessa sorgente**: retry, reconnect del live e cambio di motore sulla stessa sorgente. |
| Plugin e app | Passano a **un'altra sorgente**. |
| Nessuno dei due | Il player non scarica cataloghi e non chiama servizi esterni. |

Hook verso i plugin:

- `PlayerSource.id` opaco, ripetuto in eventi ed errori.
- `requestFilter` asincrono per ogni richiesta (decisione N1).
- `PlayerSource.refresh()` per gli URL che scadono (N2).
- `load(source, { startPosition, keepSelection, signal })` per riprendere sulla sorgente successiva (N4).
- `addSubtitle()` che accetta anche il contenuto in memoria (N6).
- Eventi `firstFrame` e `sessionEnd` (N5).

### D2. Hints della sorgente (riscritta)
Nel core entrano solo i campi che il player legge:

```ts
hints?: { filename?: string; sizeBytes?: number; notWebReady?: boolean }
```

- `filename` viene dopo `mimeType` e prima dell'estensione dell'URL, per i link debrid senza estensione.
- `sizeBytes` passa a mpegts.js come `filesize` e serve a controllare il Range.
- `notWebReady: true` sui runtime web abbassa il verdetto al massimo a `maybe`, con il motivo `SOURCE_NOT_WEB_READY`. Non lo porta a `no`, perché molti MKV marcati così funzionano in Chromium.

Tutto il resto va in `meta?: SourceMeta`:

- `videoHash`, `bingeGroup`, l'id dell'addon e simili;
- `SourceMeta` è un'interfaccia vuota che i plugin estendono con il *declaration merging* di TypeScript;
- il player non la legge mai e la passa intatta a stato ed eventi.

L'hash OpenSubtitles lo calcola il plugin dei sottotitoli, non il player. La traduzione dei `behaviorHints` di Stremio sta nel futuro plugin Stremio: `proxyHeaders.request` diventa `headers`; `filename` e `videoSize` diventano `hints`.

### D3. canPlay()
Il cuore è una funzione pura e sincrona nel core, `evaluate(source, capabilities)`. Intorno ci sono:

- `canPlay()`, asincrona, che raccoglie i probe;
- `canPlayStatic()`, sincrona, per le liste di sorgenti.

Il risultato aggiunge tre campi:

- `candidates[]`: i motori in classifica, ciascuno con verdetto e motivi;
- `unknowns[]`: cosa non è stato verificato, per esempio codec, CORS o redirect;
- `kindEvidence`: quale regola ha deciso il tipo di sorgente.

Regole del verdetto:

| Verdetto | Quando |
|---|---|
| `yes` | Contenitore e codec sono noti e confermati da `isTypeSupported` o `decodingInfo` sul percorso MSE, oppure dalla tabella statica più `canPlayType` "probably" sul percorso `src`. Un "maybe" di `canPlayType` non basta mai. |
| `no` | C'è almeno un motivo bloccante, documentato o rilevato da un probe. |
| `maybe` | Tutti gli altri casi. |

- `load()` parte anche con `maybe` e si ferma solo con `no`. `canPlay` è un controllo preliminare, non un cancello.
- `decodingInfo` si chiama solo con una configurazione completa: codec, dimensioni, bitrate e framerate. Usa il tipo giusto per il percorso (`media-source` o `file`). `smooth` e `powerEfficient` servono solo a ordinare, non a bloccare.
- `ManagedMediaSource` si rileva con un feature-detect.
- I risultati dei probe sono in cache per sessione, con chiave API + mime + codec.
- `inspect: 'none' | 'manifest' | 'sniff'` (predefinito `'none'`), con `signal` e `timeoutMs`.
- `'manifest'` è un caricamento a vuoto con la libreria scelta. Con hls.js: `loadSource` senza `attachMedia`, poi `MANIFEST_PARSED`, poi `destroy`. Con Shaka: `preload()`, da verificare sulla versione fissata. Niente parser scritti da noi.
- In `KeySystemConfig`, `videoRobustness` e `audioRobustness` diventano `string[]`, come in Shaka 5.

### D4. Errori
`code` resta l'unica fonte di verità. Una tabella pura nel core ricava tutto il resto:

- `categoryOf(code)`, `defaultRecovery(code)` e `classifyError(err)`;
- gli adapter non impostano mai a mano la categoria o il recupero.

Campi nuovi di `PlayerError`:

- `category`;
- `recovery: 'retry-same' | 'refresh-source' | 'other-engine' | 'other-source' | 'none'`;
- `confidence: 'certain' | 'likely'`;
- `phase: 'preflight' | 'startup' | 'playback'`;
- `position`, `everPlayed`, `sourceId`, `retryAfterMs`, `attempt`.

Codici nuovi:

| Codice | Quando |
|---|---|
| `NETWORK_UNAUTHORIZED` | HTTP 401 |
| `NETWORK_FORBIDDEN` | HTTP 403 |
| `NETWORK_GONE` | HTTP 404 o 410 |
| `NETWORK_RATE_LIMITED` | HTTP 429 o 509 |
| `NETWORK_UNREACHABLE` | stato 0 sulla stessa origine |
| `STARTUP_TIMEOUT` | il primo frame non arriva in tempo |
| `STALL_TIMEOUT` | il live si ferma |
| `SOURCE_NOT_MEDIA` | arriva una pagina HTML o JSON al posto del media |
| `SOURCE_NOT_WEB_READY` | flag `notWebReady` della sorgente |

Regole:

- **CORS:** uno stato 0 su un URL di un'altra origine dà `NETWORK_CORS` con `confidence: 'likely'`. Il mixed content resta `certain`, perché si controlla in modo statico.
- **`<video src>`:** l'errore `MEDIA_ERR_SRC_NOT_SUPPORTED` diventa il motivo `no` di canPlay, se c'era. Altrimenti diventa `UNKNOWN` con `confidence: 'likely'` e una lista di cause possibili.
- **Retry:** il player rispetta i flag fatali delle librerie (`data.fatal` di hls.js, `Severity.CRITICAL` di Shaka). Non aggiunge retry sopra quelli già fatti da hls.js e Shaka.
- **Messaggi:** in inglese, per lo sviluppatore. L'app traduce partendo da `code` e `params`.
- **Codici:** sono un insieme aperto. Il core esporta `isKnownCode()`.

### D5. Selezione del motore sul web (riscritta)
Il tipo di sorgente si decide in quest'ordine:

1. `drm`
2. `kind`
3. `mimeType`
4. estensione di `hints.filename`
5. estensione del path dell'URL
6. sniff, solo se richiesto
7. `progressive`

Lo sniff è una GET con `Range: bytes=0-4095`, interrotta dopo il primo blocco:

- legge le firme previste dalle specifiche (`#EXTM3U`; sync 0x47 a 0/188/376; `<MPD`; `ftyp`; EBML `1A45DFA3`; `FLV`; `<html`);
- poi legge `Content-Type`, che conta meno delle firme;
- costa una connessione: non parte mai mentre un'altra riproduzione è in corso, e non si usa quando il motore riconosce il formato da solo.

Il parametro `output=ts` di Xtream **non** entra nel core: il plugin IPTV imposta `kind`.

Regola HLS:

1. Con `drm`: Shaka. Su Safari, FairPlay passa per `streaming.useNativeHlsForFairPlay`.
2. Con `headers` o un `requestFilter` attivo: hls.js se `Hls.isSupported()`. Altrimenti `no` con `NETWORK_HEADERS_UNSUPPORTED`.
3. HLS nativo (`html-video`) se `canPlayType` risponde in modo positivo **e** `'ManagedMediaSource' in window`, come nel README di hls.js. Con `preferManagedMediaSource` per AirPlay.
4. hls.js se `Hls.isSupported()`.
5. Nativo come ultima risorsa (iOS vecchio senza MSE).
6. Altrimenti `NO_MSE`.

`engineOrder` può cambiare l'ordine, per esempio per forzare l'HLS nativo su Chrome.

Altri tipi:

| Sorgente | Motore |
|---|---|
| `.ts` / `.m2ts` live | mpegts.js con `isLive: true` |
| `.ts` / `.m2ts` senza `live` | mpegts.js con `isLive: false`, verdetto massimo `maybe` e motivo degradato `UNSUPPORTED_FEATURE` (seek non supportato, dal TODO del README di mpegts.js) |
| `.flv` | mpegts.js |
| DASH | Shaka |
| file progressivo | `<video>` |

`engineFallback` resta spento e, quando è attivo, si applica una volta sola. Tizen AVPlay e webOS seguono più avanti.

### D6. Librerie e registrazione dei motori (riscritta)
Niente scoperta automatica dei peer. L'app registra i motori in modo esplicito:

```ts
import { hlsjs } from '@monktv/player-web/engines/hlsjs';
import { shakaDash } from '@monktv/player-web/engines/shaka-dash';
import { mpegts } from '@monktv/player-web/engines/mpegts';
import { htmlVideo } from '@monktv/player-web/engines/html-video';

createPlayer({ engines: [htmlVideo(), hlsjs(), shakaDash(), mpegts()] });
```

- Ogni adapter fa `await import('<libreria>')` dentro il proprio modulo.
- Un motore non registrato non entra mai nel grafo del bundler e canPlay risponde `ENGINE_NOT_INSTALLED`.
- Le librerie sono peer **opzionali** con versione fissata e testata.

Ripartizione delle librerie:

| Caso | Libreria |
|---|---|
| HLS in chiaro, ovunque | hls.js 1.7.x (sottopercorso `hlsjs-light` per le app senza sottotitoli, audio alternativo ed EME) |
| DASH | Shaka 5.3.x, build `dist/shaka-player.dash.js` |
| Qualsiasi sorgente con DRM, HLS o DASH | Shaka 5.3.x, build `shaka-player.compiled.js` |
| TS e FLV, live e VOD | mpegts.js 1.8.x (`enableWorker`) |

- Shaka per l'HLS in chiaro solo con `engineOrder`: VIDAA, più avanti.
- dash.js fuori dalla v1.
- JASSUB in un pacchetto separato opzionale, `@monktv/player-subs-ass`, con la nota LGPL.
- mpegts.js ha un solo maintainer: versione fissata e sotto osservazione. Non esistono alternative.

### D7. Struttura del pacchetto
Monorepo pnpm con questi pacchetti:

| Pacchetto | Contenuto |
|---|---|
| `@monktv/player-core` | zero dipendenze: tipi, store, emitter, classify, select, evaluate, errori, contratti di motori e plugin; tabelle di capacità come sottopercorsi `/caps/<piattaforma>` |
| `@monktv/player-web` | un sottopercorso per motore, più `./probe` |
| `@monktv/player-react` | fase 2 |
| `@monktv/player-native` | più avanti |

Regole:

- ESM, `sideEffects: false`.
- Niente `window` o `document` all'import (SSR).
- Changesets in un gruppo "fixed".
- `size-limit`, `publint` e `attw` in CI.
- Si fissa un'API v0 con solo ciò che serve al web. Il resto di `api.ts` resta una bozza; si versiona 0.x.

### D8. Test
Progetti Playwright:

- `chrome` e `msedge` (canale ufficiale, per avere i codec proprietari);
- `firefox`;
- `webkit`, etichettato come "motore WebKit, non Safari", su un runner macOS;
- un passaggio di prova su Safari reale (manuale o con safaridriver).

Unit test con Vitest su classify, evaluate, select e la tabella degli errori, usando payload di errore registrati. Test dei tipi con `expect-type`.

Suite di contratto comune a tutti i motori. L'oracolo è la risposta del browser, non una tabella fissa: se `isTypeSupported` dice no, ci si aspetta `UNSUPPORTED_CODEC`; altrimenti la riproduzione deve partire.

Test di coerenza: se canPlay dice `no`, `load()` rifiuta con lo stesso codice; se dice `yes`, i frame avanzano.

Server ostile scritto in Node. Simula:

- assenza di CORS e di Range;
- un 302 verso un'altra origine;
- risposte 401, 403, 429 e 410 dopo N segmenti;
- `Content-Type` falsi e pagine HTML con codice 200;
- un TS che si blocca o cade;
- `max-connections=1`;
- un'origine https, per provare il mixed content.

Altri controlli:

- nessun chunk di libreria per un MP4, verificato nel log di rete;
- 20 `load()` di fila con una sola connessione media attiva alla volta;
- audio misurato con `AnalyserNode` su media della stessa origine, con `webkitAudioDecodedByteCount` come ripiego su WebKit.

## 3. Nuove decisioni (sollevate da almeno due giudici)

| ID | Decisione | Giudici | Esito |
|---|---|---|---|
| N1 | `PlayerOptions.requestFilter(req)` asincrono, con `type` `manifest`, `segment`, `key`, `license`, `subtitle` o `media`. Mappatura su hls.js `xhrSetup`/`fetchSetup`, Shaka `registerRequestFilter` e mpegts.js `config.headers` (solo statico). `<video src>` e l'HLS nativo non lo supportano, e canPlay lo dice. | 4/4 | approvata |
| N2 | `PlayerSource.refresh(ctx)` restituisce un nuovo `{url, headers}`. Si chiama una volta su `NETWORK_UNAUTHORIZED`, `NETWORK_FORBIDDEN` o `NETWORK_GONE` e prima di ogni reconnect del live. Riprende dalla posizione corrente. | 4/4 | approvata |
| N3 | Il core esporta il contratto `EngineAdapter` e il tipo `PlayerPlugin {name, apiVersion: 1, setup(player) => Unsubscribe}`. Solo tipi più `createPlayer({plugins})`: niente registro né ciclo di vita gestito. | 4/4 (lo Scettico solo nella forma minima) | approvata |
| N4 | Continuità del failover: `load(source, {startPosition, keepSelection, signal})`. Restano preferenze di lingua, volume, mute e velocità. L'errore porta con sé posizione e fase. | 4/4 | approvata |
| N5 | Eventi `firstFrame` e `sessionEnd {reason, position, duration}`. | Playback, API | approvata |
| N6 | Sottotitoli esterni sul web: `addSubtitle({url} \| {content: string \| Blob})`, `encoding` (TextDecoder), `setSubtitleOffset(s)`. In v1 si accetta solo WebVTT (`<track>`, o cue gestiti da noi per applicare l'offset). SRT e TTML: **domanda all'utente**. | 4/4 | approvata in parte |
| N7 | Runtime minimi e target di compilazione. | 4/4 | **domanda all'utente** |
| N8 | Policy del live: `startupTimeoutMs` (15 s), `stallTimeoutMs` (live, 10 s). Il reconnect sulla stessa sorgente è del player, con limiti `maxReconnects` e backoff, ed eventi `reconnecting`. Parte solo dopo un errore fatale della libreria, e per mpegts.js ricrea l'istanza come documentato. | IPTV, Playback, Scettico | approvata |
| N9 | Una sola connessione media e un solo motore attivo alla volta. Si distrugge prima di creare. `load()` sostituisce la precedente (`ABORTED`). Un token di caricamento scarta gli eventi vecchi. Niente precaricamento. | IPTV, API, Scettico | approvata |
| N10 | Opzione `logger`, livello di debug e passaggio dei dati grezzi del motore. Nessuna telemetria predefinita. Header e token oscurati in eventi, log ed errori. | Playback, API, Scettico | approvata |
| N11 | Sicurezza all'import: niente globali del browser a livello di modulo. | API, Scettico | approvata |
| N12 | Licenze: JASSUB in un pacchetto separato opzionale; file NOTICE delle librerie Apache. Licenza del pacchetto: **domanda all'utente**. | 4/4 | approvata in parte |
| N13 | Budget di dimensione in CI per ogni entry point. | 4/4 | approvata |
| N14 | Integrazione con la piattaforma web: Media Session, PiP, fullscreen, AirPlay e Remote Playback. | Playback, Scettico | **domanda all'utente** (ambito v1) |
| N15 | Modello di pacchettizzazione delle TV (app ospitata o pacchettizzata). Decide CORS, mixed content e http. | IPTV (e i casi `file://` sollevati da Playback e API) | **domanda all'utente** (prima degli adapter TV) |
| N16 | I tasti del telecomando restano all'app: si dice in modo esplicito. | Playback, IPTV | approvata |

## 4. Dove i giudici non erano d'accordo, e cosa ho scelto

- **`notWebReady`.** API lo voleva come `no`; lo Scettico non lo voleva nel core. Scelto: campo nel core, verdetto massimo `maybe`. È la maggioranza, e un `no` bloccherebbe MKV che in realtà funzionano.
- **TS senza flag live.** Lo Scettico preferiva `<video>` con un errore tipizzato. Scelto mpegts.js con `isLive: false` e il seek segnato come non supportato. È la maggioranza, ed è un comportamento documentato.
- **Sniff.** Lo Scettico preferiva HEAD e solo `Content-Type`. Scelta una GET con Range e firme dalle specifiche: molti server rifiutano HEAD o rispondono `octet-stream`. Resta opzionale.
- **Shaka come ripiego per l'HLS.** IPTV lo voleva di default. Scelto: solo tramite `engineOrder`, quindi su VIDAA o per scelta dell'app. Due motori HLS attivi raddoppiano i bug.
- **Contratto dei plugin.** Lo Scettico lo considerava YAGNI. Scelto un solo tipo `PlayerPlugin` con `setup()`, senza registro.
- **Dati delle capacità.** API voleva un pacchetto separato. Scelto: sottopercorsi di `player-core`, a parità di effetto sul bundle, con un pacchetto in meno.
- **Nome dell'errore CORS.** Scelto: il codice `NETWORK_CORS` resta, con `confidence: 'likely'` e categoria `network-blocked`.

## 5. Domande per l'utente

1. **Runtime minimi.** Quali anni di Tizen e webOS e quale versione minima di Safari/iOS supportiamo? Proposta: browser evergreen (ultime 2 versioni), Safari 17.1+, Tizen 2020+, webOS 5+ (Chromium 68+). Ogni anno in più indietro abbassa il target di compilazione e può escludere Shaka 5 o JASSUB.
2. **Sottotitoli SRT e TTML sul web.** Quale strada?
   - (a) Solo quando il motore è Shaka, che ha i suoi parser.
   - (b) Una libreria di parsing mantenuta (candidata: `media-captions`, MIT, da verificare) più cue nostri sul `TextTrack`.
   - (c) Solo WebVTT, con `UNSUPPORTED_SUBTITLE_FORMAT` per gli altri formati.

   Proposta: (b) dopo la verifica, (c) nel frattempo.
3. **Licenza del pacchetto.** MIT o Apache-2.0?
4. **ASS sul web.** Lo spediamo come pacchetto opzionale `@monktv/player-subs-ass` (JASSUB, obblighi LGPL sul WASM), o lo lasciamo fuori per ora?
5. **Ambito della v1 web.** Media Session, Picture-in-Picture, fullscreen e AirPlay/Remote Playback: dentro la v1 o dopo?
6. **Demo.** Pagina Vite in TypeScript semplice adesso, che fa anche da banco prova sulle TV, con `player-react` e la demo React Native Web nella fase 2? Oppure `player-react` subito, con una demo React Native Web fin dal primo giorno, per trovare prima i problemi di parità?
7. **App per le TV.** Ospitate su https o pacchettizzate (Tizen `.wgt`, webOS `.ipk`)? Decide se gli stream IPTV `http://` sono riproducibili. Va deciso prima degli adapter Tizen e webOS.
8. **HLS su Safari.** Nativo per primo, che dà AirPlay, PiP, consumo minore e FairPlay. Oppure hls.js per primo, come consiglia hls.js, con tracce ed errori uguali su tutti i browser. Proposta: nativo, con l'app che può cambiare l'ordine.
