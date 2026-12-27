import type { Dict } from '../../i18n';
import type { BrowserLimit } from '@monktv/player/types';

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
  /** A panel's list is still while it is open: the tracks found since ({n}), and a press shows them. */
  fresh: { one: string; other: string };
  /** The gear's panel (its button and title; its switches take Settings' names and notes); the subtitles' look (a page
   *  of the Subtitles panel). */
  playback: string;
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
  backgrounds: { shadow: string; box: string; none: string };
  delay: string;
  /** The second subtitle line (another language, above the first). */
  secondLine: string;
  /** a11y of a stepper's buttons ({name}: the row). */
  less: string;
  more: string;
  next: string;
  /** The Up Next card: its heading, its buttons and its countdown ({n} seconds). */
  upNext: string;
  prevEpisode: string;
  playNow: string;
  cancel: string;
  startsIn: string;
  /** The Skip button, by segment. */
  skip: Record<'intro' | 'recap' | 'credits', string>;
  back: string;
  live: string;
  opening: string;
  /** A source's candidate did not play and the next one opens ({next}: its source and first tag). */
  tryingNext: string;
  paused: string;
  /** a11y of the time at the bar's end: what it shows now (a tap switches). */
  remaining: string;
  length: string;
  /** While a film or an episode is paused: the clock time it ends if played on. */
  endsAt: string;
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
  /** An audio track's note: the device has no decoder for it, so it cannot be picked. */
  cannotDecode: string;
  mono: string;
  stereo: string;
  file: string;
  matches: string;
  otherLanguages: string;
  controls: string;
  retry: string;
  other: string;
  settings: string;
  add: string;
  /** The stream opened but sends nothing yet (after 3 s). */
  waiting: string;
  /** a11y of the touch zap buttons; `previous` takes {name}. */
  chUp: string;
  chDown: string;
  previous: string;
  /** Touch gestures: a double tap's seconds ({n}, signed), the held speed, the slides, the lock. */
  seconds: string;
  fast: string;
  /** While 2× is held: slide up to keep it; a11y once kept. */
  fastHint: string;
  fastKept: string;
  brightness: string;
  volume: string;
  /** The gestures' one-time guide over the first video on a touch screen. */
  guide: { seek: string; hold: string; scrub: string; zap: string; ok: string };
  lock: string;
  unlock: string;
  /** Picture in picture: its button, the device has none, it did not start; in the desktop's small
   *  window: back to the full window, stop. */
  pip: string;
  pipNone: string;
  pipFailed: string;
  pipExpand: string;
  pipStop: string;
  /** Where the app is a window (desktop, a page with a mouse): its full screen, on and off. */
  fullScreen: string;
  exitFullScreen: string;
  /** The live channel list over the picture: its button, and the a11y of its close button. */
  channels: string;
  closeChannels: string;
  /** In a browser, what it cannot do that the app can: these replace the failure's words; `needsApp` under them where
   *  this device has no link to the app. */
  browser: Record<BrowserLimit, string>;
  needsApp: string;
  /** The button to the MonkTV app for this device. */
  useApp: string;
  /** The one-time hint for a live channel full screen with a remote. */
  liveKeysHint: string;
  /** Live controls: the programme on air from its start (catch-up), or without
   *  it the channel opened again; back to the live edge; a11y of how far behind it plays ({t}). */
  restart: string;
  reload: string;
  toLive: string;
  behind: string;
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
    fresh: { one: '{n} new', other: '{n} new' },
    playback: 'Playback',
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
    backgrounds: { shadow: 'Outline', box: 'Box', none: 'None' },
    delay: 'Delay',
    secondLine: 'Second language',
    less: 'Less: {name}',
    more: 'More: {name}',
    next: 'Next episode',
    upNext: 'Next',
    prevEpisode: 'Previous episode',
    playNow: 'Play',
    cancel: 'Cancel',
    startsIn: '{n} s',
    skip: { intro: 'Skip intro', recap: 'Skip recap', credits: 'Skip credits' },
    back: 'Back',
    live: 'Live',
    opening: 'Opening',
    tryingNext: 'Trying {next}…',
    paused: 'Paused',
    remaining: 'Time left',
    length: 'Length',
    endsAt: 'Ends {t}',
    sourceGone: 'Source removed',
    rewind: 'Back 10 seconds',
    forward: 'Forward 10 seconds',
    track: 'Track {n}',
    inFile: 'In the file',
    forced: 'Forced',
    sdh: 'SDH',
    commentary: 'Commentary',
    cannotDecode: 'Not playable',
    mono: 'Mono',
    stereo: 'Stereo',
    file: 'File {n}',
    matches: 'Matches this source',
    otherLanguages: 'Other languages',
    controls: 'Show or hide the controls',
    retry: 'Try again',
    useApp: 'Use the MonkTV app',
    liveKeysHint: 'Left: channels · Right: last channel',
    restart: 'Start over',
    reload: 'Reload',
    toLive: 'Back to live',
    behind: '{t} behind live',
    browser: {
      insecure: 'Browsers block this stream (HTTP)',
      cors: 'Your provider does not answer browsers',
      format: 'The browser cannot play this format',
      headers: 'This provider needs the app',
    },
    needsApp: 'It needs the MonkTV app.',
    other: 'Other sources',
    settings: 'Settings',
    add: 'Add source',
    waiting: 'Waiting…',
    chUp: 'Next channel',
    chDown: 'Previous channel',
    previous: 'Back to {name}',
    seconds: '{n} s',
    fast: '2× speed',
    fastHint: 'Keep',
    fastKept: '2× speed kept: tap to end',
    brightness: 'Brightness',
    volume: 'Volume',
    guide: {
      seek: 'Double tap: ±10 s',
      hold: 'Hold: 2×',
      scrub: 'Drag: back and forward',
      zap: 'Swipe: change channel',
      ok: 'Tap to close',
    },
    lock: 'Lock the screen',
    unlock: 'Unlock',
    pip: 'Picture in picture',
    pipNone: 'Picture in picture is not available',
    pipFailed: 'Picture in picture did not start',
    pipExpand: 'Back to the full window',
    fullScreen: 'Full screen',
    exitFullScreen: 'Exit full screen',
    pipStop: 'Stop',
    channels: 'Channels',
    closeChannels: 'Close the channel list',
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
    fresh: { one: '{n} nuovo', other: '{n} nuovi' },
    playback: 'Riproduzione',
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
    backgrounds: { shadow: 'Contorno', box: 'Riquadro', none: 'Nessuno' },
    delay: 'Ritardo',
    secondLine: 'Seconda lingua',
    less: 'Meno: {name}',
    more: 'Più: {name}',
    next: 'Prossimo episodio',
    upNext: 'Prossimo',
    prevEpisode: 'Episodio precedente',
    playNow: 'Riproduci',
    cancel: 'Annulla',
    startsIn: '{n} s',
    skip: { intro: 'Salta la sigla', recap: 'Salta il riassunto', credits: 'Salta i titoli' },
    back: 'Indietro',
    live: 'Diretta',
    opening: 'Avvio',
    tryingNext: 'Provo {next}…',
    paused: 'In pausa',
    remaining: 'Tempo rimanente',
    length: 'Durata',
    endsAt: 'Fine {t}',
    sourceGone: 'Fonte rimossa',
    rewind: 'Indietro di 10 secondi',
    forward: 'Avanti di 10 secondi',
    track: 'Traccia {n}',
    inFile: 'Nel file',
    forced: 'Forzati',
    sdh: 'Per non udenti',
    commentary: 'Commento',
    cannotDecode: 'Non riproducibile',
    mono: 'Mono',
    stereo: 'Stereo',
    file: 'File {n}',
    matches: 'Adatto a questa fonte',
    otherLanguages: 'Altre lingue',
    controls: 'Mostra o nascondi i controlli',
    retry: 'Riprova',
    useApp: 'Usa l’app MonkTV',
    liveKeysHint: 'Sinistra: canali · Destra: ultimo canale',
    restart: 'Dall’inizio',
    reload: 'Ricarica',
    toLive: 'Torna in diretta',
    behind: '{t} di ritardo sulla diretta',
    browser: {
      insecure: 'Il browser blocca questo stream (HTTP)',
      cors: 'Il provider non risponde al browser',
      format: 'Il browser non legge questo formato',
      headers: 'Questo provider richiede l’app',
    },
    needsApp: 'Serve l’app MonkTV.',
    other: 'Altre fonti',
    settings: 'Impostazioni',
    add: 'Aggiungi fonte',
    waiting: 'In attesa…',
    chUp: 'Canale successivo',
    chDown: 'Canale precedente',
    previous: 'Torna a {name}',
    seconds: '{n} s',
    fast: 'Velocità 2×',
    fastHint: 'Mantieni',
    fastKept: 'Velocità 2× fissa: tocca per disattivarla',
    brightness: 'Luminosità',
    volume: 'Volume',
    guide: {
      seek: 'Doppio tocco: ±10 s',
      hold: 'Tieni premuto: 2×',
      scrub: 'Trascina: avanti e indietro',
      zap: 'Scorri: cambia canale',
      ok: 'Tocca per chiudere',
    },
    lock: 'Blocca lo schermo',
    unlock: 'Sblocca',
    pip: 'Picture in picture',
    pipNone: 'Picture in picture non disponibile',
    pipFailed: 'Picture in picture non riuscito',
    pipExpand: 'Torna alla finestra intera',
    fullScreen: 'Schermo intero',
    exitFullScreen: 'Esci dallo schermo intero',
    pipStop: 'Interrompi',
    channels: 'Canali',
    closeChannels: 'Chiudi l’elenco dei canali',
  },
};
