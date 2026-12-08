import type { Dict } from '../../i18n';
import type { BrowserLimit, PipRefusal } from '@monktv/player/types';
import type { PlayMessage } from '../../play';

interface Failure {
  title: string;
  body: string;
}

export interface PlayerStrings {
  play: string;
  pause: string;
  /** The HUD's panels: the season's episodes, the sources found for what plays. */
  episodes: string;
  sources: string;
  audio: string;
  subtitles: string;
  off: string;
  /** The subtitles chip when none plays. */
  subtitlesOff: string;
  /** The Audio panel of a file with one track. */
  oneAudio: string;
  /** A panel's list is still while it is open: the tracks found since ({n}), and a press shows them. */
  fresh: string;
  /** The gear's panel (its button and title) and its rows; the subtitles' look (a page of the Subtitles panel). */
  playback: string;
  autoplay: string;
  autoSkip: string;
  look: string;
  /** The look's sample line. */
  sample: string;
  speed: string;
  picture: string;
  fits: { contain: string; fill: string; cover: string };
  size: string;
  position: string;
  color: string;
  colors: { white: string; yellow: string; cyan: string };
  background: string;
  backgrounds: { shadow: string; box: string };
  delay: string;
  /** a11y of a stepper's buttons ({name}: the row). */
  less: string;
  more: string;
  /** The Up Next card: its heading, its buttons and its countdown ({n} seconds). */
  next: string;
  prevEpisode: string;
  playNow: string;
  cancel: string;
  startsIn: string;
  /** The Skip button, by segment. */
  skip: Record<'intro' | 'recap' | 'credits', string>;
  back: string;
  live: string;
  opening: string;
  /** A source's candidate did not play and the next one opens ({source}: the one that did not play; {next}: what
   *  opens now, its source and first tag). */
  tryingNext: string;
  paused: string;
  /** a11y of the time at the bar's end: what it shows now (a tap switches). */
  remaining: string;
  length: string;
  nextAt: string;
  /** While a film or an episode is paused: the clock time it ends if played on. */
  endsAt: string;
  noGuide: string;
  sourceGone: string;
  rewind: string;
  forward: string;
  track: string;
  /** The panels' notes: where a track comes from, its kind, the sound's channels, an add-on's nth file of a language
   *  ({n}), a file timed to the release that plays; Other languages. */
  inFile: string;
  forced: string;
  sdh: string;
  commentary: string;
  mono: string;
  stereo: string;
  file: string;
  matches: string;
  otherLanguages: string;
  controls: string;
  retry: string;
  other: string;
  settings: string;
  /** The stream opened but sends nothing yet (after 3 s). */
  waiting: string;
  /** a11y of the touch zap buttons; `previous` takes {name}. */
  chUp: string;
  chDown: string;
  previous: string;
  /** Touch gestures: a double tap's seconds ({n}, signed), the held speed, the slides, the lock. */
  seconds: string;
  fast: string;
  /** While 2× is held: how to keep it; kept: how to end it. */
  fastHint: string;
  fastKept: string;
  brightness: string;
  volume: string;
  /** The gestures' one-time guide over the first video on a touch screen. */
  guide: { slide: string; seek: string; hold: string; scrub: string; zap: string; ok: string };
  lock: string;
  unlock: string;
  /** Picture in picture: its button, why it did not start (in general, and as the system said), and in the desktop's
   *  small window: back to the full window, stop. */
  pip: string;
  pipRefused: string;
  pipWhy: Record<PipRefusal['why'], string>;
  pipExpand: string;
  pipStop: string;
  /** The live channel list over the picture: its button, and the a11y of its close button. */
  channels: string;
  closeChannels: string;
  failures: Record<PlayMessage, Failure>;
  /** In a browser, what it cannot do that the app can: these replace the failure's words. */
  browser: Record<BrowserLimit, Failure>;
  /** The button to the MonkTV app for this device. */
  useApp: string;
  /** The one-time hint for a live channel full screen with a remote. */
  liveKeysHint: string;
  /** Live controls (as ARVIO's): the programme on air from its start (catch-up), and why it cannot; back to the live
   *  edge; how far behind it plays ({t}); a paused stream whose buffer is full. */
  restart: string;
  toLive: string;
  behind: string;
  full: string;
  /** A channel cannot pick another source: these replace the title wording. */
  channelFailures: Partial<Record<PlayMessage, Failure>>;
}

export const strings: Dict<PlayerStrings> = {
  en: {
    play: 'Play',
    pause: 'Pause',
    episodes: 'Episodes',
    sources: 'Sources',
    audio: 'Audio',
    subtitles: 'Subtitles',
    off: 'Off',
    subtitlesOff: 'Subtitles off',
    oneAudio: 'This file has one audio track',
    fresh: '{n} new · Show',
    playback: 'Playback',
    autoplay: 'Next episode',
    autoSkip: 'Skip intros and recaps',
    look: 'Appearance',
    sample: 'Subtitles will look like this',
    speed: 'Speed',
    picture: 'Picture',
    fits: { contain: 'Fit', fill: 'Stretch', cover: 'Zoom' },
    size: 'Size',
    position: 'Position',
    color: 'Colour',
    colors: { white: 'White', yellow: 'Yellow', cyan: 'Cyan' },
    background: 'Background',
    backgrounds: { shadow: 'Outline', box: 'Box' },
    delay: 'Delay',
    less: 'Less: {name}',
    more: 'More: {name}',
    next: 'Next episode',
    prevEpisode: 'Previous episode',
    playNow: 'Play now',
    cancel: 'Cancel',
    startsIn: 'Starts in {n} s',
    skip: { intro: 'Skip intro', recap: 'Skip recap', credits: 'Skip credits' },
    back: 'Back',
    live: 'Live',
    opening: 'Opening',
    tryingNext: "{source} didn't play this. Trying {next}…",
    paused: 'Paused',
    remaining: 'Time left',
    length: 'Length',
    nextAt: 'Next at {t}',
    endsAt: 'Ends at {t}',
    noGuide: 'No programme information',
    sourceGone: 'This source was removed. Add it again in Settings.',
    rewind: 'Back 10 seconds',
    forward: 'Forward 10 seconds',
    track: 'Track {n}',
    inFile: 'In the file',
    forced: 'Forced',
    sdh: 'SDH',
    commentary: 'Commentary',
    mono: 'Mono',
    stereo: 'Stereo',
    file: 'File {n}',
    matches: 'Matches this source',
    otherLanguages: 'Other languages',
    controls: 'Show or hide the controls',
    retry: 'Try again',
    useApp: 'Use the MonkTV app',
    liveKeysHint: 'Left opens the channel list, Right goes back to the channel before',
    restart: 'Restart',
    toLive: 'Back to live',
    behind: '{t} behind live',
    full: 'Buffer full: your provider may close the paused channel',
    browser: {
      insecure: {
        title: 'This stream is not secure (HTTP)',
        body: 'Browsers block it on this page. The MonkTV app plays it.',
      },
      cors: {
        title: 'Your provider does not let browsers play it',
        body: 'Or its server is not answering. The MonkTV app connects to it directly.',
      },
      format: {
        title: 'The browser cannot read this video or audio format',
        body: 'Such as MKV, HEVC or AC-3. The MonkTV app plays it.',
      },
      headers: { title: 'This provider needs the app', body: 'A browser cannot connect to it.' },
    },
    other: 'Other sources',
    settings: 'Open settings',
    waiting: 'Waiting for the stream…',
    chUp: 'Next channel',
    chDown: 'Previous channel',
    previous: 'Back to {name}',
    seconds: '{n} s',
    fast: '2× speed',
    fastHint: 'Slide up to keep',
    fastKept: '2× kept · tap to end',
    brightness: 'Brightness',
    volume: 'Volume',
    guide: {
      slide: 'Slide up or down',
      seek: 'Double tap a side: 10 s back or on',
      hold: 'Hold: 2× speed',
      scrub: 'Drag sideways: move through the video',
      zap: 'Swipe sideways: another channel',
      ok: 'Tap to start',
    },
    lock: 'Lock the screen',
    unlock: 'Tap to unlock',
    pip: 'Picture in picture',
    pipRefused: 'Picture in picture is not available for this video',
    pipWhy: {
      unsupported: 'This device has no picture in picture',
      backgroundMode: 'Picture in picture is missing from this build (background audio)',
      audioSession: 'Picture in picture did not start: the app could not take the sound',
      notShown: 'Picture in picture did not start: the video is not on screen',
      noPicture: 'Picture in picture did not start: the video had no picture to show yet',
      notPossible: 'Picture in picture is not possible now: another app may be using it',
      failed: 'Picture in picture did not start: the system refused it',
    },
    pipExpand: 'Back to the full window',
    pipStop: 'Stop',
    channels: 'Channels',
    closeChannels: 'Close the channel list',
    failures: {
      refused: {
        title: 'The server refused this video',
        body: 'It refused the file or did not send one that plays. Pick another source, or try again later.',
      },
      'refused-shared': {
        title: 'Your provider refused the stream',
        body: 'Your account may be in use on another device, or still counts the last stream. Stop it there, or wait a few seconds, then try again.',
      },
      busy: { title: 'The app is playing in another window', body: 'Close the other tab or window, then try again.' },
      offline: { title: 'You are offline', body: 'Check the connection, then try again.' },
      network: { title: 'Your provider did not answer', body: 'Try again in a moment, or pick another source.' },
      'not-found': {
        title: 'This video is no longer available',
        body: 'Your provider removed it. Pick another source.',
      },
      unsupported: { title: 'This device cannot play this format', body: 'Pick another source for this title.' },
      'no-sources': { title: 'Add a source to watch', body: 'Sources are added in Settings.' },
      'nothing-found': {
        title: 'None of your sources has this title',
        body: 'Pick a source on the title page, or add another source.',
      },
      unsure: {
        title: 'This may be a different title',
        body: 'Your sources have something close, but not surely this. Pick it on the title page if it is.',
      },
      limits: {
        title: 'Outside your quality limits',
        body: 'Your sources have it, outside what Settings › Playback lets play by itself. Pick a source on the title page.',
      },
      'not-ready': {
        title: 'Your source is still loading',
        body: 'Its list of movies and series has not loaded yet. Try again in a moment.',
      },
      'not-searched': {
        title: 'Your sources could not be searched',
        body: 'The title page shows why. Try again in a moment.',
      },
      'in-use': {
        title: 'Your account is in use',
        body: 'Nothing was opened. Stop the stream on another device, or wait a few seconds, then try again.',
      },
    },
    channelFailures: {
      'not-found': {
        title: 'This channel is no longer available',
        body: 'Your provider removed it. Try again later, or pick another channel.',
      },
      unsupported: { title: 'This device cannot play this format', body: 'Pick another channel.' },
      network: { title: 'Your provider did not answer', body: 'Try again in a moment.' },
    },
  },
  it: {
    play: 'Riproduci',
    pause: 'Pausa',
    episodes: 'Episodi',
    sources: 'Fonti',
    audio: 'Audio',
    subtitles: 'Sottotitoli',
    off: 'Disattivati',
    subtitlesOff: 'Sottotitoli disattivati',
    oneAudio: 'Questo file ha una sola traccia audio',
    fresh: '{n} nuove · Mostra',
    playback: 'Riproduzione',
    autoplay: 'Episodio successivo',
    autoSkip: 'Salta sigle e riassunti',
    look: 'Aspetto',
    sample: 'I sottotitoli saranno così',
    speed: 'Velocità',
    picture: 'Immagine',
    fits: { contain: 'Adatta', fill: 'Allunga', cover: 'Zoom' },
    size: 'Dimensione',
    position: 'Posizione',
    color: 'Colore',
    colors: { white: 'Bianco', yellow: 'Giallo', cyan: 'Ciano' },
    background: 'Sfondo',
    backgrounds: { shadow: 'Contorno', box: 'Riquadro' },
    delay: 'Ritardo',
    less: 'Meno: {name}',
    more: 'Più: {name}',
    next: 'Prossimo episodio',
    prevEpisode: 'Episodio precedente',
    playNow: 'Riproduci ora',
    cancel: 'Annulla',
    startsIn: 'Inizia tra {n} s',
    skip: { intro: 'Salta la sigla', recap: 'Salta il riassunto', credits: 'Salta i titoli di coda' },
    back: 'Indietro',
    live: 'Diretta',
    opening: 'Avvio in corso',
    tryingNext: '{source} non ha riprodotto questo titolo. Provo {next}…',
    paused: 'In pausa',
    remaining: 'Tempo rimanente',
    length: 'Durata',
    nextAt: 'Dopo, alle {t}',
    endsAt: 'Finisce alle {t}',
    noGuide: 'Nessuna informazione sul programma',
    sourceGone: 'Questa fonte è stata rimossa. Aggiungila di nuovo in Opzioni.',
    rewind: 'Indietro di 10 secondi',
    forward: 'Avanti di 10 secondi',
    track: 'Traccia {n}',
    inFile: 'Nel file',
    forced: 'Forzati',
    sdh: 'Per non udenti',
    commentary: 'Commento',
    mono: 'Mono',
    stereo: 'Stereo',
    file: 'File {n}',
    matches: 'Adatto a questa fonte',
    otherLanguages: 'Altre lingue',
    controls: 'Mostra o nascondi i controlli',
    retry: 'Riprova',
    useApp: 'Usa l’app MonkTV',
    liveKeysHint: 'Sinistra apre la lista dei canali, Destra torna al canale di prima',
    restart: 'Ricomincia',
    toLive: 'Torna in diretta',
    behind: '{t} dietro la diretta',
    full: 'Buffer pieno: il provider potrebbe chiudere il canale in pausa',
    browser: {
      insecure: {
        title: 'Questo flusso non è protetto (HTTP)',
        body: 'I browser lo bloccano. L’app MonkTV lo riproduce.',
      },
      cors: {
        title: 'Il server del tuo provider non permette la riproduzione nei browser',
        body: 'Oppure non risponde. L’app MonkTV si collega direttamente.',
      },
      format: {
        title: 'Il browser non legge questo formato video o audio',
        body: 'Come MKV, HEVC o AC-3. L’app MonkTV lo riproduce.',
      },
      headers: { title: 'Questo provider richiede l’app', body: 'Il browser non può collegarsi.' },
    },
    other: 'Altre fonti',
    settings: 'Apri le opzioni',
    waiting: 'In attesa dello stream…',
    chUp: 'Canale successivo',
    chDown: 'Canale precedente',
    previous: 'Torna a {name}',
    seconds: '{n} s',
    fast: 'Velocità 2×',
    fastHint: 'Scorri su per mantenerla',
    fastKept: '2× fissa · tocca per tornare',
    brightness: 'Luminosità',
    volume: 'Volume',
    guide: {
      slide: 'Scorri su o giù',
      seek: 'Doppio tocco ai lati: 10 s indietro o avanti',
      hold: 'Tieni premuto: velocità 2×',
      scrub: 'Trascina di lato: muoviti nel video',
      zap: 'Scorri di lato: cambia canale',
      ok: 'Tocca per iniziare',
    },
    lock: 'Blocca lo schermo',
    unlock: 'Tocca per sbloccare',
    pip: 'Picture in picture',
    pipRefused: 'Picture in picture non disponibile per questo video',
    pipWhy: {
      unsupported: 'Questo dispositivo non ha il picture in picture',
      backgroundMode: 'Picture in picture assente da questa build (audio in background)',
      audioSession: "Picture in picture non avviato: l'app non ha potuto prendere l'audio",
      notShown: 'Picture in picture non avviato: il video non è sullo schermo',
      noPicture: 'Picture in picture non avviato: il video non aveva ancora un fotogramma da mostrare',
      notPossible: "Picture in picture non possibile ora: forse lo usa un'altra app",
      failed: 'Picture in picture non avviato: il sistema lo ha rifiutato',
    },
    pipExpand: 'Torna alla finestra intera',
    pipStop: 'Interrompi',
    channels: 'Canali',
    closeChannels: "Chiudi l'elenco dei canali",
    failures: {
      refused: {
        title: 'Il server ha rifiutato questo video',
        body: 'Ha rifiutato il file o non ne ha inviato uno riproducibile. Scegli un’altra fonte o riprova più tardi.',
      },
      'refused-shared': {
        title: 'Il provider ha rifiutato lo stream',
        body: 'Il tuo account potrebbe essere in uso su un altro dispositivo o contare ancora l’ultimo stream. Fermalo lì o attendi qualche secondo, poi riprova.',
      },
      busy: {
        title: 'L’app è in riproduzione in un’altra finestra',
        body: 'Chiudi l’altra scheda o finestra, poi riprova.',
      },
      offline: { title: 'Sei offline', body: 'Controlla la connessione, poi riprova.' },
      network: { title: 'Il provider non ha risposto', body: 'Riprova tra poco o scegli un’altra fonte.' },
      'not-found': {
        title: 'Questo video non è più disponibile',
        body: 'Il provider lo ha rimosso. Scegli un’altra fonte.',
      },
      unsupported: {
        title: 'Questo dispositivo non può riprodurre questo formato',
        body: 'Scegli un’altra fonte per questo titolo.',
      },
      'no-sources': { title: 'Aggiungi una fonte per guardare', body: 'Le fonti si aggiungono in Opzioni.' },
      'nothing-found': {
        title: 'Nessuna delle tue fonti ha questo titolo',
        body: 'Scegli una fonte nella pagina del titolo o aggiungine un’altra.',
      },
      unsure: {
        title: 'Potrebbe essere un altro titolo',
        body: 'Le tue fonti hanno qualcosa di simile, ma non per forza questo. Sceglilo nella pagina del titolo se è lui.',
      },
      limits: {
        title: 'Fuori dai tuoi limiti di qualità',
        body: 'Le tue fonti lo hanno, fuori da ciò che Opzioni › Riproduzione fa partire da solo. Scegli una fonte nella pagina del titolo.',
      },
      'not-ready': {
        title: 'La fonte sta ancora caricando',
        body: 'Il suo elenco di film e serie non è ancora caricato. Riprova tra poco.',
      },
      'not-searched': {
        title: 'Non è stato possibile cercare nelle tue fonti',
        body: 'La pagina del titolo mostra perché. Riprova tra poco.',
      },
      'in-use': {
        title: 'L’account è in uso',
        body: 'Non è stato aperto nulla. Ferma lo stream sull’altro dispositivo o attendi qualche secondo, poi riprova.',
      },
    },
    channelFailures: {
      'not-found': {
        title: 'Questo canale non è più disponibile',
        body: 'Il provider lo ha rimosso. Riprova più tardi o scegli un altro canale.',
      },
      unsupported: { title: 'Questo dispositivo non può riprodurre questo formato', body: 'Scegli un altro canale.' },
      network: { title: 'Il provider non ha risposto', body: 'Riprova tra poco.' },
    },
  },
};
