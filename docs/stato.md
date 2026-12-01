# Stato attuale

TypeScript, monorepo pnpm. Circa 36.000 righe di codice TypeScript e 32.000 di test, più Swift e Kotlin.
**È troppo per quello che fa**: ridurre è uno degli obiettivi.

## Com'è fatto

```
apps/iptv/app       schermate e logica comuni (React Native; sul web React Native Web)
apps/iptv/web       build web, Tizen e webOS (Vite)
apps/iptv/native    build Android e iPhone (Expo), moduli nativi, test su emulatori
apps/demo           pagina per provare solo il player
packages/player-*   API comune, player web, player nativo, sottotitoli
packages/source-*   Xtream, M3U, Stalker, Jellyfin; source-core ha i tipi e il client HTTP
packages/meta-*     TMDB, MDBList, Cinemeta
packages/stremio-addon, catalog-store (catalogo locale), epg-xmltv (guida TV)
tests, fixtures     test nel browser, server finti, dati generati
```

- **Piattaforma:** `#app-plugins/*`, `#monktv-preset` e `#native-engine` scelgono il codice di ogni build. Le altre differenze sono nei
  file `.native`, `.tizen` e `.webos`, sparsi nell'app.
- **Avvio di un video:** schermata → `player/controller.ts` → resolver della fonte (crea l'URL) → player della piattaforma.
- **Dati:** su web e TV il catalogo sta in un Web Worker con IndexedDB. Se il Worker non parte, lo stesso codice gira nel
  thread della UI. Le app native non hanno un worker: usano SQLite e dividono il lavoro in blocchi da 8 ms.
- **Livelli:** `pnpm lint:arch` blocca gli import sbagliati. Le regole sono in `.dependency-cruiser.mjs`: cambiale insieme all'architettura.

## Differenze dai requisiti

| Requisito | Oggi |
|---|---|
| Fonti in ordine, provate una alla volta | **Manca.** Tra le corrispondenze sicure dei film, l'app sceglie prima quella già iniziata, poi quella compatibile, poi quella della fonte attiva. Se fallisce **non passa a un'altra fonte** |
| Tutte le fonti nella pagina del titolo | **Parziale.** Libreria e add-on Stremio hanno logiche e sezioni separate. Per una serie si passa alla pagina della libreria |
| L'app si può usare subito | **No.** Senza una fonte resta nella configurazione. Poi si apre la TV in diretta, non la Home |
| Catalogo senza configurazione | **No.** TMDB richiede la chiave dell'utente; Cinemeta va attivato e ha solo due liste per film e due per serie. Senza nessuno dei due, la Home non ha liste pubbliche |
| Contenuti separati dalle fonti | **Parziale.** Home, ricerca e pagina del titolo usano i cataloghi pubblici, ma Film e Serie mostrano ancora quelli del provider |
| Una codebase | **Parziale.** Le schermate sono comuni, ma focus, tasti, dati e piattaforma sono ancora divisi in più punti dell'app |
| Tutti i dispositivi | Mancano tvOS, VIDAA, computer e Vega OS (alcuni nuovi Fire TV). iPad non è mai stato provato |

## Problemi principali

1. **`apps/iptv/app/src/player/controller.ts`** (circa 800 righe) unisce connessioni, account, nuovi tentativi, cambio canale, salti, background,
   progressi e layout. È la parte più delicata e va ripensata. La regola di una connessione deve essere garantita da **un solo punto**,
   idealmente nel pacchetto del player e valido per tutte le fonti, non da controlli sparsi.
2. **La logica del player è divisa** tra `player-web`, `player-native`, app e moduli nativi, con funzioni diverse secondo la piattaforma.
3. **`apps/iptv/app/src/data/worker-main.ts`** (circa 960 righe) gestisce tutto: fonti, sincronizzazione, guida, account, segreti e ricerca.
4. **Il catalogo su misura (`catalog-store`) è complesso.** Verifica se serve ancora ora che i contenuti arrivano dai cataloghi pubblici, o se
   basta un database con un indice per collegare i titoli alle fonti.
5. **La build web è pesante:** circa 220 kB di JavaScript iniziale compresso; Tizen e webOS circa 268 kB. Il worker pesa circa 80 kB.
6. **Gli strumenti sono molti e si sovrappongono:** pnpm, Vite, tsdown, Metro, Vitest, Playwright, ESLint, dependency-cruiser, size-limit,
   es-check, publint e attw. Alcuni controllano pacchetti pubblici, ma i nostri sono solo interni. Non c'è un formatter.
7. **Molti commenti citano documenti eliminati** (`DESIGN §…`, `docs/decisions.md`, `R-*`, `A-*`, `README`). Ignorali e toglili
   dai file che modifichi.

## Cosa è stato provato

| Piattaforma | Provato | Non provato |
|---|---|---|
| Web | Chromium, Firefox e WebKit con server finti | Safari vero e il provider vero dal browser, con i suoi redirect |
| Tizen, webOS | Build aperte da `file://` in Chromium | **Qualsiasi TV vera** |
| Android | Emulatori telefono e TV (arm64): MKV, MP4, salti, diretta, telecomando | Dispositivi veri, 32 bit, audio, 4K; la rotazione con il player attuale; Stalker, Jellyfin, sottotitoli esterni |
| iPhone | Simulatore: MKV, MP4, 4K, diretta, rotazione. Tre film veri, tramite un programma locale e **prima** dell'ultima correzione dei salti | **iPhone vero**: audio, HDR, decodifica hardware, batteria e connessione diretta al provider |

**La build non è verificata dopo l'ultimo cambio di nome e struttura**: APK e IPA non sono mai stati creati dalla struttura attuale. Nell'ultimo
giro, interrotto, sono passati 2.868 test e uno è fallito: un nome cambiato nei dati di prova. È stato corretto, ma non riprovato.
I 17 test severi sulle connessioni erano passati prima del cambio di nome.

## Problemi aperti

- **iPhone, installazione:** iOS ha rifiutato un'app firmata con un team Apple gratuito (`0xe8008018`, poi `0xe8008024`). La causa non è nota.
- **iPhone, possibile chiusura:** una volta, all'avvio di un film, l'audio di Apple ha chiuso l'app (`AURemoteIO::Start`, `_ReportRPCTimeout`).
  Il Mac era appena uscito dallo stop, ma non è provato che fosse la causa.
- **Android, immagine ferma:** il video può bloccarsi mentre l'audio continua. `react-native-video` comunica la posizione, non i fotogrammi mostrati.
- **Identificativi:** gli id delle app (`dev.tuo.*`, quelli di Tizen e webOS) e i nomi dei dati salvati (`tuo-catalog`, `tuo:`, `tuo.sources`,
  `#tuo:`) usano ancora il vecchio nome. Vanno scelti prima della prima versione pubblica: cambiarli dopo farebbe perdere i dati o
  installerebbe una seconda app.
- **Prima di distribuire:** l'APK usa una firma di debug. MPVKit è LGPL e collegato in modo statico: vanno rispettati i suoi obblighi.

## Da dove partire

1. **Verifica che il progetto si compili** ([sviluppo.md](sviluppo.md)) e prova l'app di oggi come farebbe un utente.
2. **Scegli l'architettura e gli strumenti.** Costruisci una piccola prova completa (Home → titolo → fonte → video) su web, Android,
   iPhone e una TV web, prima di spostare tutto il resto.
3. **Riparti dal player:** un'API unica, un solo punto che gestisce le connessioni e le stesse prove su ogni piattaforma.
4. **Poi le fonti:** stessa interfaccia per tutte, ordine scelto dall'utente, tentativi uno alla volta e scelta manuale.
5. **Poi cataloghi, primo avvio e UI** ([ui.md](ui.md)). **Infine le piattaforme mancanti.**

Prestazioni, connessioni e prove su dispositivi veri fanno parte di **ogni** passo, non solo dell'ultimo.
