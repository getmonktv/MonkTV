# Giudici, giro 3: sorgenti, metadati, catalogo, app IPTV e sottotitoli SRT

28-11-2026. Il documento finale è `docs/design/iptv-app.md`. La sua §10 elenca, punto per punto, come è stato gestito ogni
must-change; qui c'è la sintesi in italiano. Le citazioni dei peer sono in DESIGN e nei report `w3/R-*.md`.

Giudici del design (5): **Prestazioni** (TV di fascia bassa e cataloghi enormi), **API/DX** (architettura a plugin, build minime
per piattaforma), **IPTV** (parità con TiviMate/ARVIO, stranezze reali dei provider), **Scettico** (regole, fattibilità stanotte,
rischi), **Completezza**.
Giudici SRT (4): **Playback/sottotitoli**, **API/DX + bundle**, **IPTV/TV**, **Scettico** (manutenzione e supply chain).

## 1. Decisione SRT

**Scelta: B, `subsrt-ts@2.1.3`** (versione esatta) in un pacchetto separato `@monktv/player-subs-srt`, caricato con `import()` lazy.
Converte SRT in WebVTT e il risultato passa dal percorso `<track>` che esiste già. È stata la scelta di tutti e quattro i giudici.

| Opzione | Playback | API/DX | IPTV | Scettico | Media |
|---|---|---|---|---|---|
| A `subtitle` | 3 | 2 | 2 | 2 | **2,25** |
| B `subsrt-ts` | 7 | 7,5 | 7 | 7 | **7,1** |
| C `srt-parser-2` / `@plussub` / `media-captions` | 3 | 4,5 / 3 / 2 | 3 | 3 | **3,4** (miglior C per giudice) |
| D solo WebVTT in v1 | 6 | 6 | 5 | 6 | **5,75** |
| (`ass-compiler`, solo per ASS come testo, non è un'opzione SRT) | – | 7 | – | – | – |

Perché B:
- `subtitle` importa `stream` di Node in cima al suo unico file ESM. Nel browser o in RN servirebbero polyfill o alias, cioè un hack.
- Le librerie C non passano il gate di manutenzione, oppure sbagliano i tempi: `@plussub` legge male i millisecondi scritti con il punto.
- D è il comportamento già approvato (Q2) e resta il default per ogni build senza il plugin. Però l'SRT è il formato più comune dei
  provider di sottotitoli e degli add-on, e con D mancherebbe su hls.js/nativo web, sulle TV e su iOS/tvOS.

Condizioni accettate (DESIGN §1.5):
1. Decodifichiamo i byte noi: controllo del BOM UTF-8/UTF-16, poi `TextDecoder(encoding)`. Se l'encoding non è supportato, l'errore è
   tipizzato, mai testo illeggibile.
2. Normalizziamo: tutti gli a-capo diventano `\n` e togliamo gli spazi, tab e NBSP **in fondo** a ogni riga. Senza questo passo
   subsrt-ts perde in silenzio le cue (lo hanno verificato due giudici). La struttura non viene mai riparata: niente indici aggiunti,
   niente righe vuote inserite.
3. Solo l'import di default documentato (`parse`/`build`), nessun deep import.
4. Il VTT si costruisce da `content`, non da `text` (che ha i tag rimossi). `-->` dentro il testo viene sostituito e i tag di override
   ASS vengono tolti.
5. Guardia contro le perdite silenziose. Se ci sono 0 cue con righe di timing presenti, l'errore è `UNSUPPORTED_SUBTITLE_FORMAT`.
   Se le cue sono meno del 90 % delle righe di timing, c'è un avviso non fatale con il numero di cue perse.
6. Nessuna conversione dove l'SRT è già nativo: Shaka e Android/Media3.
7. L'hook `subtitleConverters` nel player è una modifica dell'API pubblica, quindi **lo decidi tu (U1)**. Nel frattempo l'app chiama
   `srtToVtt` e passa VTT con l'API di oggi.
8. Le lacune note vengono documentate e segnalate upstream, mai patchate: manca l'indice, ore oltre 99, suffisso di coordinate,
   manca la riga vuota, spazio prima dell'indice.
9. `matchAll` (ES2020) è nel parser VTT di subsrt-ts, che noi non usiamo. Sulle TV lo copre il polyfill core-js della build legacy,
   e es-check lo controlla.
10. Misura su 10k cue a 6x e poi sul dispositivo. Sopra 300 ms la conversione va nel worker.

Disaccordi tra i giudici SRT e come li ho risolti:
- **Normalizzare gli spazi finali.** Playback e IPTV la chiedevano come integrazione. API/DX diceva "niente riscritture con regex
  nostre", lo Scettico "documentare". Ho scelto di toccare solo a-capo e spazi finali, che in SRT non hanno significato, e di non
  riparare mai la struttura.
- **Quando consegnarlo.** Playback e Scettico dicono che può aspettare il primo plugin di sottotitoli. Il pacchetto si costruisce
  stanotte come STRETCH, autonomo e senza toccare il core. Il collegamento al player aspetta U1.
- **ASS come testo con `ass-compiler`.** È una decisione separata (IPTV), quindi l'ho tolto dalle dipendenze di subs-srt.
- **Gate di manutenzione.** Lo Scettico ha notato che subsrt-ts ha 3 anni senza release (2023-10 → 2026-10) e un solo maintainer.
  Ora la regola è unica per tutte le librerie: un fix scritto da una persona negli ultimi 12 mesi **e** una release negli ultimi
  24 mesi, ricontrollati a ogni aggiornamento. subsrt-ts la passa. media-captions, ultima release 2024-07, resta fuori in modo coerente.

## 2. Voti del design

| Giudice | Voto | Approva | Punti must-change |
|---|---|---|---|
| Prestazioni | 7 | sì | 5 |
| API/DX + plugin | 6,5 | no | 5 |
| IPTV | 7 | no | 7 |
| Scettico | 7 | sì | 5 |
| Completezza | 6 | no | 17 |
| **Media** | **6,7** | 2 su 5 | 39 |

Per la regola del giro 2 (si passa solo senza bocciature e con media ≥ 7) la bozza non passava. Passa la forma riscritta, che è
DESIGN.md finale con tutti i must-change integrati. **Nessun must-change è stato respinto.** Quattro sono stati accolti con una
variante, spiegata sotto.

## 3. Cosa è cambiato (le cose più importanti)

1. **Ingest limitato** (§2.8). Il corpo della risposta si legge a pezzi e si contano i byte. Sotto un limite per tipo di dispositivo
   (tv-low 24 MB, tv 48 MB, desktop/nativo 96 MB) si usa `JSON.parse` nel worker. Sopra il limite si passa a `@streamparser/json@0.0.26`
   (MIT, 0 dipendenze): circa 8 volte più lento ma con memoria limitata. Se la richiesta unica fallisce, si scarica per categoria
   (con la guardia anti-loop di OwnTV). Ci sono limiti di ammissione per tipo di contenuto. Se un catalogo è troppo grande compare il
   messaggio "catalogo troppo grande per questo dispositivo", mai un crash per memoria.
2. **URL delle M3U** (tutti i giudici). Le righe M3U ora hanno un `Locator`. Se l'URL ha la forma Xtream si salvano solo il template,
   l'id e l'estensione; utente e password stanno nel record delle credenziali, mai nel catalogo salvato. Gli altri URL sono una colonna
   "fredda" compressa per prefisso.
3. **Stessi id in modalità Xtream e M3U.** Il plugin M3U ricava l'id numerico dall'URL in forma Xtream, quindi il fallback mantiene lo
   stesso `SourceId` e gli stessi id. Preferiti, cronologia e progressi restano validi (c'è un test di migrazione).
4. **Divisione tra thread** (API/DX). Il worker sincronizza (`SyncSession`). Il thread UI risolve gli URL di riproduzione
   (`PlayResolver`, puro, senza rete a ogni cambio canale) e tiene `refresh`. Ogni plugin ha un `./descriptor` minuscolo che tutte le
   build possono importare: così il web può riconoscere un link Stalker e spiegare "serve l'app Android/iOS".
5. **`sync(kinds, sinks)`**. Un file M3U si scarica una volta sola e alimenta live, film e serie nello stesso passaggio. Prima erano
   tre download su un account da 3 connessioni.
6. **Ricetta del worker** (variante). Il giudice API/DX ha mostrato che `worker.format:'iife'` con `import()` non compila e che con la
   build solo legacy il file del worker non viene emesso. La sua soluzione era `?worker&inline`. Io ho scelto due build Vite in
   **modalità libreria iife** separate: `data-worker.js`, e `epg-addon.js` caricato con `importScripts`. Hanno import core-js espliciti,
   e es-check e size-limit lavorano direttamente sui file. Così il codice del worker non è duplicato come stringa nel chunk iniziale e
   resta fuori dal percorso critico di avvio. Il primo controllo del gate dispositivi diventa "il Worker classico parte dal `.wgt`/`.ipk`".
7. **Senza worker niente blocchi dell'interfaccia.** Si usa il parser in streaming dal primo byte, la prima sincronizzazione avviene
   dietro una schermata "Aggiornamento catalogo" e l'aggiornamento automatico è spento.
8. **Proprietà dei buffer.** Il worker tiene la ricerca (uFuzzy), gli id, gli URL e l'EPG. La UI riceve solo copie delle colonne da
   disegnare. Nuovo budget: worker ≤ 64 MB.
9. **Pulizia dei nomi rimandata.** La generazione 1 usa i nomi grezzi; raggruppamento, ricerca e ordine per nome arrivano in 1.1, in
   background.
10. **Formati live** (IPTV). `allowed_output_formats` non è più un filtro, perché i pannelli mentono (OwnTV): conta solo a parità.
    Se un formato fallisce su un canale, l'app lo ricorda per 7 giorni.
11. **Catch-up.** Nessuna prova degli URL in anticipo: prima si prova `/timeshift/`, le altre forme solo se fallisce, sempre passando
    da `ConnectionGuard`, e la forma che funziona viene ricordata. I giorni passati arrivano da `get_simple_data_table`. Il fuso orario
    usa `server_info.timezone` (gestisce l'ora legale) e corregge l'orologio sbagliato della TV.
12. **EPG.** Si aggiorna quando la guida copre meno di 12 h future. `get_short_epg` si chiede solo per i canali che hanno un id EPG,
    con al massimo 6 richieste al minuto e una cache negativa. La Guida è filtrata per gruppo e mostra tutti i canali, con
    "Nessuna informazione" dove mancano dati.
13. **Connessioni.** Ogni host ha una corsia in primo piano e una in background. Stream e richieste API insieme non superano
    `max_connections` (eccezione documentata per gli account da 1 connessione, verificata nello smoke test). Dopo un errore di limite
    si riprova una volta dopo 4 s.
14. **Account scaduto o bannato.** Si mostra lo stato dell'account; non partono download e non scatta il fallback (che costerebbe
    75 MB con 7 s di attesa).
15. **Stalker dentro get.php.** Uso la congiunzione di StreamVault, verificata alle righe 555-570: un `mac=` isolato non basta più a
    deviare un account Xtream.
16. **Mixed content.** "Funziona ovunque" era stato verificato solo sulle API. Ora i redirect https→http sono classificati come
    `NETWORK_MIXED_CONTENT`. Lo smoke test con `MONKTV_LIVE_PLAY=1` apre un live, un film e un timeshift solo se ci sono almeno 2 slot liberi.
17. **Completezza.** Aggiunti:
    - progressi per episodio (`EpisodeKey`, guardato ≥ 90 %, ripresa, prossimo episodio);
    - ciclo di vita (in background: stop, lease rilasciata, sync in pausa);
    - un solo strato video persistente (il `<video>` non cambia mai genitore);
    - schermo sempre acceso per piattaforma;
    - mappa dei tasti del telecomando;
    - onboarding TV con campi separati;
    - schema delle impostazioni e dei segreti dichiarato dai plugin;
    - contratto `SubtitleProvider` (niente moviehash: costerebbe una connessione in più);
    - multi-sorgente minimo;
    - versioni del formato salvato, recupero da quota piena e IDB assente;
    - distribuzione Tizen/webOS/store;
    - i18n di base.
18. **Budget nuovi.**
    - cambio categoria ≤ 100/250 ms;
    - tasto canale → `player.load` ≤ 50/150 ms;
    - Indietro → lista ≤ 150/400 ms;
    - primo frame ≤ 1,5 s;
    - proxy "tv-low" a 20x CPU;
    - fixture "huge" con heap a 256 MB.
19. **Stack.** `vite@7.3.8` al posto di 7.3.1 (anche nelle fixture del player). **Rimosso il pin di Electron**, che dipende da te (U4).
    Banner esplicito in DESIGN: **TV e VIDAA sono "best effort, non supportati"** finché il gate su TV vere non passa.
20. **Scope di stanotte** (Scettico, con una variante). La linea di taglio è in §8: MUST contro STRETCH. Lavorando con agenti in
    parallelo, i pacchetti isolati che lo Scettico rimandava (EPG, metadati, SRT, Ricerca, Serie, webOS) diventano unità STRETCH:
    entrano solo se passano i loro test e non bloccano mai il MUST.

## 4. Disaccordi tra giudici del design e scelte

| Tema | Posizioni | Scelta |
|---|---|---|
| Worker per TV | API/DX: `?worker&inline`; Prestazioni: worker fuori dal percorso critico | Build libreria iife separate più `importScripts` (punto 6) |
| Scope | Scettico: taglio netto; orchestratore: unità parallele | MUST e STRETCH (punto 20) |
| Connessioni con account da 1 | Completezza: stream e API contati sempre insieme | Insieme se `max_connections` ≥ 2; con 1 la corsia in primo piano resta accanto allo stream, e lo smoke test verifica `active_cons` |
| Cinemeta | Bozza: attivo di default; Scettico: opt-in | Opt-in all'onboarding con informativa (U8) |
| MAC valido dentro la regola Stalker | Scettico: parte della congiunzione | StreamVault lo valida *dopo*: errore di validazione, non un altro percorso |
| Screensaver | Completezza cita Jellyfin `'screensaver'` | Quella citazione riguarda il salvaschermo di Jellyfin. Tizen usa `webapis.appcommon.setScreenSaver`; per webOS è un controllo sul dispositivo |
| Origine http per i provider http (U3) | Bozza: opzionale; Scettico: no | Raccomandato **no** |

## 5. Domande aperte per te

- **U1** Aggiungere `subtitleConverters` all'API pubblica del player? Nel frattempo l'app converte da sola.
- **U2** TMDB: solo la chiave dell'utente (raccomandato) o una chiave inclusa nell'app?
- **U3** Origine http per i provider solo-http? Raccomandato no.
- **U4** Electron nella v1?
- **U5** TV vere (Tizen 2020, webOS 5) e una Fire TV Stick per il gate? È l'acquisto più economico e utile.
- **U6** Una sola connessione per account di default, o usarne 3 per l'anteprima?
- **U7** Abbinamento col telefono via relay cloud (sarebbe un server) o solo LAN nell'app nativa? Raccomandato: solo LAN.
- **U8** Cinemeta opt-in all'onboarding? Raccomandato sì.

## 6. Rischi che restano

- RNW gira sotto il minimo documentato (Chrome 96) su tutte le TV.
- Worker, IDB e cache del codice dall'origine pacchettizzata non sono verificati.
- Hermes non ha worker.
- Le sorgenti solo M3U costano 30-60 s alla prima sincronizzazione su TV.
- I loghi dei provider possono rallentare lo scorrimento.
- Il rapporto di velocità tra desktop e TV non è misurato.
- Le sessioni HLS possono restare aperte sul server dopo lo stop.
- La maggior parte dei pannelli non ha CORS, quindi su web/TV finirà spesso in `NETWORK_CORS`.
- Le password stanno in IndexedDB in chiaro sulle TV condivise.
- Cinemeta e TMDB non hanno uno SLA.
- subsrt-ts ha un solo maintainer.
