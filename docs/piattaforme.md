# Piattaforme e player

## Motori di oggi

| Piattaforma | Motore | Perché / limiti |
|---|---|---|
| Web | `<video>`, hls.js, Shaka (DASH e DRM), mpegts.js | Il browser decide formati, CORS e HTTP |
| Tizen, webOS | `<video>`, hls.js, mpegts.js | Niente Shaka. Su Tizen c'è anche **AVPlay**, non ancora usato: da valutare perché accede al player nativo |
| Android, Android TV, Fire TV | Media3 1.8.0 con `react-native-video` 6.19.3 | L'estensione FFmpeg di Media3 non si può aggiungere: AC-3, DTS e TrueHD dipendono dal dispositivo o dall'impianto audio collegato |
| iPhone | libmpv (MPVKit 1.0.0) | AVPlayer non apre MKV o MPEG-TS diretto. Nuvio e Swiftfin usano mpv |

Esiste un'API comune (`player-core`), ma non tutte le piattaforme hanno le stesse funzioni. Su Android e iPhone, per esempio, i sottotitoli esterni non
sono verificati; su iPhone mancano DASH e SmoothStreaming. Non ci sono RTSP o DRM nativi.

`packages/player-core/caps-data` contiene i dati usati per generare le tabelle dei formati (`pnpm gen:caps`).
**Sono ricerche, non prove sui dispositivi.** I dati iPhone basati su AVPlayer e VLCKit non descrivono il player attuale, che usa mpv.
Le note che rimandano ad altri file non sono più disponibili.

## Limiti del web

- Una pagina HTTPS non può usare un provider HTTP. Molti server Xtream reindirizzano lo stream a un indirizzo HTTP, anche se l'API usa HTTPS.
- hls.js, mpegts.js e le API richiedono il permesso CORS del server. `<video src>` può riprodurre senza, ma supporta meno formati.
- Il browser non permette di impostare `User-Agent` o `Cookie`, quindi Stalker non funziona.
- **Senza un server nostro questi limiti non si possono aggirare**: l'app deve spiegarli. Una versione web HTTP è possibile,
  ma va decisa con il creatore.
- Le prove WebKit di Playwright non equivalgono a Safari: codec e HLS nativo sono diversi.

## TV web

- Il codice va compilato per **Chromium 68** (Tizen 2020 e webOS 5). Le build usano script classici e polyfill perché l'app parte da
  `file://`. L'attributo `crossorigin` sugli script impedisce l'avvio: oggi la build lo toglie.
- Il Worker può non partire da `file://`. Serve un'alternativa, oppure bisogna eliminare questa dipendenza. Anche il codice del Worker ha bisogno dei suoi
  polyfill.
- Il supporto di DTS cambia molto secondo marca e anno. Memoria e CPU sono limitate. I dati dichiarati vanno verificati sulla TV.
- Su VIDAA l'app può essere una pagina HTTPS ospitata: lì i provider HTTP sarebbero bloccati. I nuovi Fire TV con **Vega OS** non eseguono app Android.
- Per installare l'app su Tizen servono certificati Samsung legati alla TV. Su webOS si usa la Developer Mode.

## Android

- Un unico APK funziona su telefono e TV; l'app controlla `Platform.isTV`.
- La vecchia vista video deve essere svuotata, inattiva e rimossa prima di crearne una nuova. Se non conferma, dopo 3 secondi viene rimossa comunque.
- **Fai arrivare ogni tasto una sola volta.** Oggi norigin gestisce il focus e i pulsanti React Native non prendono quello di Android, altrimenti
  OK può contare due volte. L'adattatore nativo di norigin non segnala il rilascio dei tasti, quindi l'app ne usa uno suo.
- Se i tempi del flusso tornano indietro, Media3 si blocca. Oggi l'app riapre il canale dopo 10 secondi.

## iPhone

- **Schermo nero con audio:** MPVKit legge la dimensione del layer Metal solo quando prepara il video (issue #3). Se in quel momento il layer è 1×1, non si
  vede nulla. Oggi il layer ha sempre la dimensione dello schermo in orizzontale; la vista lo ridimensiona con `dwidth` e `dheight`.
  La correzione è stata provata insieme a quella dell'avvio, quindi non è certo che basti da sola.
- FFmpeg non verifica i certificati TLS da solo: il modulo usa i certificati di Mozilla (`scripts/cacert.mjs`).
- **I messaggi di log di mpv contengono gli URL:** non mostrarli e non salvarli. Possono arrivare dopo altri eventi: svuota la coda prima di
  comunicare la fine o un errore.
- Non leggere proprietà di mpv in modo sincrono sul thread principale.
- L'IPA creata da `ipa.sh` non è firmata. Per salvare le credenziali, la firma deve includere il permesso Keychain.
- Dopo ogni aggiornamento di MPVKit, controlla le librerie collegate in `MpvPlayer.podspec`.

## Salti

I player nativi comunicano il vecchio tempo finché il salto non finisce. Se ogni pressione parte da quel tempo, alcune vanno perse. **Somma le pressioni
al punto di arrivo**, come ARVIO e Jellyfin (`player/seek.ts`). Trascinare la barra porta a un punto preciso con un solo salto, al rilascio.
