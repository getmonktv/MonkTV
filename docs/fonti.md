# Fonti e cataloghi

## Come deve funzionare

1. I cataloghi pubblici mostrano un titolo e i suoi id TMDB o IMDb.
2. L'app lo cerca nelle fonti dell'utente, **senza aprire stream**.
3. **Guarda** prova le fonti nell'ordine scelto dall'utente, una alla volta. La pagina del titolo le mostra tutte e permette di sceglierne una.
4. Ogni fonte usa la stessa interfaccia: cerca il titolo, elenca le versioni e prepara il link solo quando serve.

**Oggi non funziona così**: vedi [stato.md](stato.md). TV in diretta e guida dipendono invece dalla fonte, perché non hanno un catalogo pubblico equivalente.

## Collegare i titoli

- Se il provider fornisce l'id TMDB, usa quello. Nel catalogo misurato lo aveva circa l'84–85% di film e serie.
- Altrimenti confronta titolo e anno dopo aver tolto lingua, qualità e prefissi. **Non avviare mai in automatico una corrispondenza incerta**: mostrala tra
  le possibili. Il prefisso `IT:` può far parte del titolo, come in "IT: Chapter Two".
- Nel catalogo possono esserci titoli duplicati, id sbagliati e più versioni dello stesso film.
- Durante un aggiornamento gli **indici delle righe cambiano**. Usa id stabili e non unire righe vecchie con account o link nuovi.

## Fonti IPTV

Nel catalogo misurato c'erano circa 9.000 canali, 30.000 righe di film e 7.500 serie. La lista M3U pesava 75 MB, e l'86% era composto da episodi.
Non caricare tutto in memoria e non bloccare la UI.

**Xtream**
- Se un link M3U contiene un accesso Xtream (`get.php` con utente e password), usa l'API Xtream: ha più informazioni. Se non funziona, usa la lista M3U.
  ARVIO segue la stessa idea.
- **Mantieni protocollo e porta inseriti dall'utente.** `server_info` può indicare valori sbagliati.
- Numeri e valori vuoti arrivano in formati diversi: `"0"`, `""`, `null`. Lo stesso film può comparire in più categorie.
- Se l'elenco completo fallisce, si può scaricare una categoria alla volta. Alcuni pannelli però ignorano `category_id` e rispondono sempre con tutto:
  bisogna accorgersene e fermarsi.
- L'XMLTV può coprire solo un giorno prima e uno dopo. I titoli dell'EPG breve sono in base64. Usa i timestamp, non gli orari di testo.
- I programmi già trasmessi usano l'ora locale del server, quindi attenzione all'ora legale. I formati degli URL variano tra i pannelli.

**M3U**
- Leggi il file a blocchi. Può avere BOM, qualsiasi fine riga, virgolette errate, righe lunghissime o nessuna intestazione.
- Riconosci `#EXTVLCOPT`, `#EXTHTTP`, `#KODIPROP`, `#EXTGRP` e gli header scritti dopo `|` nell'URL. Possono comparire prima o dopo `#EXTINF`.
- **Quasi ogni riga può contenere le credenziali.** Salvale una volta sola, al sicuro, e separale dalle righe.

**Stalker** (solo app native; **mai provato su un portale vero**)
- Usa solo il MAC e i dati inseriti dall'utente. Non generare identità e non provare varianti. Un redirect a un altro server non deve ricevere questi dati.
- I link possono essere temporanei: crealo solo quando si preme Guarda, con un solo `create_link` per tentativo.
- Film e serie arrivano a pagine da circa 14 titoli. Oggi ci si ferma a 200 pagine per tipo, quindi i cataloghi grandi sono **incompleti**.
- Dopo un errore 401 o 403, l'app non fa altre richieste per 5 minuti. Mancano l'accesso con POST e l'API v3.

## Altre fonti

**Jellyfin** (**mai provato su un server vero**)
- Il video originale è `/Videos/{id}/stream?static=true&mediaSourceId=…`. **Attenzione:** per cartelle DVD o Blu-ray il server avvia comunque ffmpeg, quindi vanno
  escluse.
- Salva il token, non la password. Un nuovo accesso con lo stesso `DeviceId` annulla il precedente. Nei link usa `ApiKey`, non il vecchio `api_key`.
- Oggi l'app usa solo la versione principale e non sincronizza i progressi con il server. I sottotitoli esterni mancano.

**Add-on Stremio**
- Sono supportati solo i link HTTP(S) diretti. Torrent e altri tipi vengono contati ma non aperti. Le liste degli add-on non sono ancora usate.
- **L'intero URL dell'add-on è segreto**: spesso contiene le chiavi. L'add-on vede l'IP e il titolo cercato, quindi l'utente deve saperlo prima.
- Non cercare negli add-on per locandine e liste: solo per il titolo aperto. Oggi la ricerca parte quando l'utente la chiede.
  L'avvio automatico dopo Guarda è compatibile con la nuova idea, ma va spiegato all'utente.

**Plex** non è implementato.

## Cataloghi pubblici

| Servizio | Da sapere |
|---|---|
| **TMDB** | Contenuti in italiano, immagini, cast e liste. Serve una chiave. Richiede avviso e logo; i dati si possono conservare al massimo 6 mesi. L'uso gratuito è solo non commerciale: **verifica le condizioni prima della distribuzione**. Il filtro per anno è esatto: senza risultati, prova anche senza anno. Con `include_image_language` arrivano più loghi |
| **Cinemeta** | Senza chiave, solo in inglese e senza garanzie di servizio. Usa id IMDb. Ha poche liste, ma permette di mostrare subito una Home |
| **MDBList** | Come ARVIO, leggiamo `mdblist.com/lists/{utente}/{lista}/json` senza chiave. È un indirizzo **non documentato** e può smettere di funzionare. Non ha CORS, quindi non va sul web; su TV vere non è stato provato. Dà gli id TMDB, poi serve TMDB per le schede. Dopo un errore non riprovare per 30 minuti e non aggirare un rifiuto |

- **Da decidere con il creatore: come avere un catalogo completo senza chiedere una chiave TMDB.** ARVIO ne include una nell'APK.
  Qualsiasi chiave inclusa nell'app si può estrarre, e un proxy non è permesso. Considera condizioni d'uso, limiti e sostituzione della chiave. Cinemeta
  può essere la prima soluzione. **La chiave temporanea ricevuta serve solo per lo sviluppo**: non va salvata nella repo o inclusa nell'app.
- Le liste "Top 10 di oggi" usate da ARVIO contengono 72 e 99 titoli: mostrale come "Più popolari", non come Top 10.
- Prima di aggiungere le liste dei servizi di streaming, aggiungi l'attribuzione richiesta da JustWatch.
- Oggi le liste restano solo in memoria e vengono riscaricate a ogni avvio. Una Home da zero ha fatto circa 100 richieste: prevedi una cache su disco,
  carica solo ciò che si vede e unisci le richieste uguali.
