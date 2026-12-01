# UI e primo avvio

**Vanno rifatti.** La UI attuale non è un riferimento. Parti dalle schermate che contano, su TV e telefono, poi decidi quali componenti servono.
Usa ARVIO come riferimento per l'esperienza. **Non copiarne codice, logo, nome o grafica.**

## Primo avvio

**Oggi:** lingua → aggiunta obbligatoria di una fonte → TMDB o Cinemeta → TV in diretta.

**Obiettivo:**
1. Apri l'app e vedi subito una Home completa, nella lingua del dispositivo e senza account.
2. Puoi esplorare titoli, trame e immagini anche senza fonti.
3. Quando premi **Guarda** senza fonti, l'app ti aiuta ad aggiungerne una, poi torna allo stesso film.
4. Basta **incollare un link**: l'app riconosce il tipo e controlla l'account. Le opzioni avanzate restano nascoste.
5. Nelle impostazioni puoi aggiungere, disattivare e **ordinare** le fonti. Ogni fonte deve mostrare se funziona e, in caso contrario, il motivo.

Digitare un link con il telecomando è scomodo: valuta come inserirlo dal telefono tramite la rete locale, **senza un server nostro**. Verifica
quali piattaforme lo permettono.

## Cosa prendere da ARVIO

- **Home:** immagine a tutto schermo del titolo selezionato, logo e trama in alto a sinistra, file di locandine in basso. Alcune sfumature scure
  mantengono leggibile il testo.
- **Durante lo scorrimento** il focus si sposta subito. Lo sfondo cambia solo dopo una breve pausa (circa 420 ms in ARVIO) e quando la nuova
  immagine è pronta. Se tieni premuto un tasto, non carica le immagini intermedie.
- **Focus chiaro e uguale ovunque:** bordo bianco e leggero ingrandimento, rapido. La scheda selezionata resta nella stessa posizione e la fila scorre.
- **Pagina del titolo:** grande sfondo, logo e un pulsante principale **Guarda** o **Riprendi**. Accanto c'è **Fonti**; più in basso episodi, cast
  e titoli simili. Formato e qualità si vedono solo nell'elenco delle fonti, non sulle locandine.
- **Player:** comandi semplici che spariscono da soli, titolo, ora di fine, barra visibile, audio, sottotitoli e fonti.
- **TV in diretta:** gruppi, anteprima e guida, con la stessa riproduzione tra anteprima e schermo intero. Il riferimento per la guida è TiviMate.
- **Se manca un'immagine**, mostra il titolo, non le iniziali.

Non prendere da ARVIO il precaricamento delle fonti o le anteprime video nella Home. Il primo viola la regola sulle connessioni, le altre usano rete
e risorse.

## Esperienza

- La struttura deve adattarsi a telecomando, tocco, mouse e tastiera. Non basta ingrandire la versione telefono per la TV.
- **Dopo ogni azione si deve vedere subito una risposta.** Dopo Guarda il Player si apre immediatamente. Quando prova più fonti,
  mostra quale sta provando, perché una è fallita e come scegliere un'altra.
- Con Indietro si torna esattamente al punto di prima, con lo stesso focus e la stessa posizione. Nessun tasto deve agire due volte.
- Il PIN parentale esiste già e deve coprire anche ricerca, cataloghi, add-on e riproduzione. Non perderlo rifacendo le schermate.
- Testi in italiano e inglese, brevi e senza termini tecnici.

## Scorrimento

- Crea solo gli elementi visibili. Non passare decine di migliaia di oggetti alla UI. Carica immagini della dimensione corretta e annulla quelle che
  non servono più.
- Evita sfocature grandi, ombre pesanti e molte animazioni sulle TV lente. Anima solo posizione, scala e opacità.
- **Misura sul dispositivo più lento**, con i tasti premuti a lungo e durante la sincronizzazione. Il Mac e l'emulatore non mostrano le prestazioni di una TV.
- Riferimento di Chromium sul Mac, in un vecchio test con 9.000 canali e 31.000 righe di film (circa 25.000 titoli unici): per mostrare il focus servivano circa 33 ms, ma con la CPU
  rallentata 20 volte **circa 125 ms**. Senza dispositivo vero, è solo un'indicazione.
- **Obiettivo:** risposta al tasto entro un fotogramma dove possibile, nessun blocco visibile e memoria stabile durante l'uso. Imposta limiti per le TV vere
  prima di scegliere le librerie.
