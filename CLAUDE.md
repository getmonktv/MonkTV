# MonkTV: requisiti e metodo

Queste sono le decisioni del creatore. **Tutto il resto si può rifare**: librerie, cartelle, pacchetti, UI, strumenti e il codice
attuale. Il codice è un punto di partenza, non un modello. Se funziona, non vuol dire che sia fatto nel modo migliore.

## Cosa deve essere

- **Un solo player e una sola app per ogni dispositivo**: telefoni, tablet, TV (Android TV, Fire TV, Tizen, webOS, VIDAA, Apple TV),
  web e computer. Film, serie e TV in diretta, con più formati possibile.
- **Una sola codebase.** Quello che cambia tra le piattaforme sta in un pacchetto con un'interfaccia comune. L'app lo importa e non
  sa quale versione sta usando. Ogni build contiene solo quello che serve alla sua piattaforma.
- **Contenuti e fonti sono separati, come in ARVIO.** Locandine, liste e trame arrivano da cataloghi pubblici (TMDB, Cinemeta, MDBList).
  Le fonti dell'utente servono solo per la riproduzione.
- **L'utente ordina le fonti.** Quando preme Guarda vengono provate in quell'ordine, una alla volta. Dalla pagina del titolo può
  scegliere qualsiasi fonte trovata.
- **Meno configurazione possibile.** UI e primo avvio vanno rifatti, in stile ARVIO/Netflix.
- **Veloce anche sulle TV lente**, soprattutto nello scorrimento.

## La regola che non si può rompere: una connessione

**Una fonte IPTV usa al massimo un solo stream alla volta, qualunque sia il limite dell'account.** L'account può essere condiviso: una
connessione in più può buttare fuori un'altra persona.

1. Prima si chiude **davvero** il vecchio stream, cancellando le richieste e aspettando che siano chiuse. **Poi** si apre subito
   il nuovo, **senza attese fisse**.
2. Vale sempre: cambio canale, salti, anteprima, cambio di versione o fonte, nuovi tentativi, errori, app in background, più schede.
3. Niente precaricamenti, anteprime automatiche o richieste di prova verso gli stream.
4. Se il server conta ancora il vecchio stream e rifiuta il nuovo, l'app lo dice. Non prova ad aggirare il limite.

Prima di toccare player, fonti o ciclo di vita dell'app leggi [docs/connessioni.md](docs/connessioni.md).

## Altri vincoli

- **Nessun server o proxy nostro, nessuna conversione dei video** (transcodifica o remux). Se una piattaforma non può riprodurre
  qualcosa, l'app lo dice chiaramente.
- **Credenziali e link restano sul dispositivo.** Non devono mai comparire in log, messaggi di errore, commit, test o documenti, e non
  vanno mai inviati ai servizi di metadati. Non salvare chiavi API nella repo, nemmeno temporanee.

## Come lavorare

- **Correggi la causa nel punto giusto**, anche se poi devi cambiare tutto il resto. Un problema del player si risolve nel pacchetto del player,
  mai con una pezza nell'app. Niente soluzioni temporanee.
- **Semplicità:** meno file e meno logica possibile. Usa librerie diffuse e mantenute. Scrivi codice nostro solo dove non bastano.
- **Scegli gli strumenti misurandoli.** Contano velocità e poco codice. Valuta le versioni più recenti di Node, Bun e Vite+, e i migliori
  linter e formatter. Controlla che funzionino con **tutte** le build: i vincoli sono in [docs/sviluppo.md](docs/sviluppo.md).
- **Prima di una scelta importante guarda come fanno gli altri:** ARVIO, Stremio, Nuvio, OwnTV, TiviMate, StreamVault, Jellyfin,
  Swiftfin. Studia le soluzioni, non copiare il codice: controlla sempre la licenza.
- **Prova l'app come un utente**, con tocchi o telecomando, e **guarda le immagini**. Un test verde, richieste corrette o un
  tempo che scorre non dimostrano che il video si veda.
- **I test non devono fare rumore.** Usa i server finti. Un account vero si usa solo con il permesso del proprietario.
- **Distingui tra provato e probabile.** Emulatori e simulatori non sono dispositivi veri.
- **Lavora su `main`** e aggiorna i documenti nello stesso commit. Descrivono lo stato di oggi: niente diari, cronologie o cose ovvie.

## Documenti

| File | Quando serve |
|---|---|
| [docs/stato.md](docs/stato.md) | Sempre: cosa c'è, cosa non va e da dove partire |
| [docs/connessioni.md](docs/connessioni.md) | Player, fonti, TV in diretta, background |
| [docs/piattaforme.md](docs/piattaforme.md) | Motori video, formati e limiti dei dispositivi |
| [docs/fonti.md](docs/fonti.md) | Xtream, M3U, Stalker, Jellyfin, Stremio, TMDB e liste |
| [docs/ui.md](docs/ui.md) | UI, primo avvio, telecomando e scorrimento |
| [docs/sviluppo.md](docs/sviluppo.md) | Comandi, strumenti, build e test |
