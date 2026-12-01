# Connessioni

La regola è in [CLAUDE.md](../CLAUDE.md). Qui ci sono i fatti da tenere presenti, anche se riscrivi tutto.

## Come si comportano i server

- **Possono contare uno stream anche dopo la chiusura.** Su un provider vero sono serviti da pochi secondi a 16,8. Non possiamo
  evitarlo, e aspettare un tempo fisso non dà garanzie.
- **Una richiesta annullata può contare comunque.** Con Xtream, `/live/…` può registrare la connessione **prima** del redirect al server video.
- **Un account pieno può rispondere 403, 429 o 458**, oppure scollegare un'altra persona. `active_cons` di `player_api.php` può essere in
  ritardo. Tra il controllo e l'apertura può collegarsi qualcun altro.
- **Un film richiede più richieste**: un MP4 con l'indice alla fine o un MKV ne usa 2–3 solo per partire, e ogni salto può aggiungerne
  una. Devono essere **una dopo l'altra**, mai insieme.
- **Con HLS ogni playlist e segmento è una richiesta**, e il server può contare la sessione per alcuni secondi dopo la chiusura. Se le connessioni
  sono limitate, conviene TS quando è disponibile.
- API, guida e locandine non sono stream, ma usano lo stesso server: limitale e fermale durante la riproduzione. Un download già
  iniziato oggi può finire insieme allo stream.

## Come fa ARVIO

Guarda `IptvPlaybackConnections`, `LiveTvStreamGate` e le issue #849, #866 e #867: **ferma, cancella le richieste, controlla l'account
solo quando serve e poi apre**. Spostare il focus su un canale non lo avvia. Lo stesso player passa dall'anteprima allo schermo intero,
senza crearne un altro.
Non copiare il suo precaricamento delle fonti quando l'utente ci passa sopra.

## Come si chiude davvero uno stream

| Piattaforma | Problema | Soluzione attuale |
|---|---|---|
| Web e TV web | Il loader fetch di mpegts.js 1.8.2 non annulla sempre la richiesta | `player-web` usa un loader basato su `BaseLoader`, il cui `abort()` la annulla sempre. Il `<video>` viene svuotato |
| Più schede web | Ogni scheda ha il suo player | Una sola scheda alla volta può aprire uno stream (Web Locks, `platform/streamLock.ts`) |
| Android | `react-native-video` può aprire una fonte appena sostituita. Media3 riprova da solo: ha fatto due richieste in 2 ms | Ogni fonte ha la sua vista. `modules/stream-connections` (OkHttp) non invia richieste finché le precedenti non sono annullate. `disableDisconnectError` blocca i nuovi tentativi |
| iPhone | **FFmpeg apre la nuova richiesta prima di chiudere la vecchia durante un salto**, anche con `multiple_requests`. Lo fanno quindi anche mpv e VLC | `modules/mpv-player` usa `stream_cb` e avio: `avio_closep`, poi `avio_open2`. Un nuovo player aspetta la chiusura dei precedenti; dopo 3 s dà errore |
| iPhone, HLS | Dopo un calo di rete FFmpeg ha chiesto la playlist 6 volte in 11 ms, una alla volta | Aperto: nessuna opzione lo evita in modo affidabile |
| iPhone, background | iOS sospende JavaScript prima di avvisarlo | Il modulo nativo chiude lo stream su `didEnterBackground` |

**Già scartati su iPhone:**
- **VLCKit 4 alpha:** nei salti apriva prima di chiudere.
- **URLSession in pausa:** in un secondo ha scaricato comunque 347 MB.
- **`becomeStream`:** il socket restava aperto anche dopo che iOS lo dava per chiuso.

`stream-connections` usa un'API sperimentale di react-native-video. **Dopo ogni aggiornamento di react-native-video, Media3, mpegts.js o MPVKit**,
controlla che le chiusure funzionino ancora e conta le richieste.

## Cosa deve sempre succedere

- **Vince l'ultima azione.** Un'azione superata non deve aprire nulla, nemmeno se la sua risposta arriva in ritardo.
- Se premi più volte CH±, si apre un solo canale alla fine. Oggi una pressione isolata parte subito, mentre quelle ravvicinate aspettano 500 ms
  senza nuove pressioni. Serve a non aprire canali inutili: **non è un'attesa tra due stream**.
- Premere OK sul canale già aperto non lo riapre. Anteprima e schermo intero usano lo stesso stream.
- Il Player si apre subito e mostra caricamento o errore. Chi esce durante il caricamento annulla l'apertura.
- Con l'app in background, gli stream vengono chiusi e non se ne aprono altri. Al ritorno non deve ripartire un film finito o in errore.
- I nuovi tentativi sono pochi, limitati e uno alla volta. Dopo un rifiuto per limite raggiunto, l'app mostra "account pieno".
- **I tentativi tra le fonti da aggiungere** devono chiudere ogni fonte prima di aprire la successiva. Se l'account è pieno, la stessa fonte non va
  provata di nuovo, nemmeno con un'altra versione.
- Due fonti possono usare **lo stesso account** (Xtream e la sua lista M3U, oppure il link di un add-on) e condividono il limite. Oggi host, utente e password
  permettono di riconoscerlo, ma non attraverso redirect o nomi diversi dello stesso server.

## Come verificarlo

- **Conta gli stream sul server, non solo nell'app:** massimo aperto insieme, ordine tra chiusura e apertura, richieste rimaste aperte e risposte 458.
- **Se un intermediario blocca la seconda richiesta, "massimo 1" non dimostra nulla.** Deve registrare anche i tentativi bloccati.
- Prova server lenti e redirect, conteggi in ritardo, errori, rete assente, salti, CH± veloce, uscita durante l'apertura, background e cambio fonte.
- `pnpm iptv:e2e:connections` fa questi controlli sul web (17 scenari, circa 27 minuti). Per i dispositivi: [sviluppo.md](sviluppo.md).
- **Account vero:** apri uno stream solo con 0 connessioni attive, uno alla volta. Se `active_cons` non è 0, fermati. Alla fine elimina
  l'account dall'emulatore. `device-tests/ui/real.mjs` è solo un programma di test per iPhone, non fa parte dell'app.
