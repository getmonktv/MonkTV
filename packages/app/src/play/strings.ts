// What the user reads when playing stops, in one table: the player's error screen (a title, then what to do) and the
// one line a toast shows off the player (Home, TV, Search, a live preview).
import type { Dict } from '../i18n';
import type { PlayMessage } from './controller';

export interface Failure {
  title: string;
  body: string;
}

export interface PlayStrings {
  /** Each message: the player's title and body, and `toast`, its one line off the player. */
  failures: Record<PlayMessage, Failure & { toast: string }>;
  /** A channel cannot pick another source: on the player these replace the title wording. */
  channelFailures: Partial<Record<PlayMessage, Failure>>;
  /** 'unsupported' when the format that failed is known: the player's title, {name} its short name ('MPEG-2'). */
  cannotPlay: Record<'video' | 'audio', string>;
}

export const playStrings: Dict<PlayStrings> = {
  en: {
    failures: {
      refused: {
        title: 'The server refused this video',
        body: 'It refused the file or did not send one that plays. Pick another source, or try again later.',
        toast:
          'The server refused this video, or did not send one that plays. Pick another source, or try again later.',
      },
      'refused-shared': {
        title: 'Your provider refused the stream',
        body: 'Your account may be in use on another device, or still counts the last stream. Stop it there, or wait a few seconds, then try again.',
        toast:
          'The provider refused the stream: the account may be in use on another device, or still counts the last stream. Stop it there, or wait a few seconds, then try again.',
      },
      unknown: {
        title: 'This video did not play',
        body: 'This device may not play its format, or the server refused it. Pick another source, or try again later.',
        toast:
          'This video did not play: this device may not play its format, or the server refused it. Pick another source, or try again later.',
      },
      'unknown-shared': {
        title: 'This stream did not play',
        body: 'This device may not play its format, or your provider refused it: your account may be in use on another device, or still count the last stream. Pick another source, or wait a few seconds and try again.',
        toast:
          'The stream did not play: this device may not play its format, or the provider refused it (the account may be in use on another device, or still count the last stream). Try again in a few seconds.',
      },
      busy: {
        title: 'The app is playing in another window',
        body: 'Close the other tab or window, then try again.',
        toast: 'Another window of the app is still playing. Close it and try again.',
      },
      offline: {
        title: 'You are offline',
        body: 'Check the connection, then try again.',
        toast: 'You are offline. Check the connection and try again.',
      },
      network: {
        title: 'Your provider did not answer',
        body: 'Try again in a moment, or pick another source.',
        toast: 'The provider did not answer. Try again in a moment.',
      },
      'not-found': {
        title: 'This video is no longer available',
        body: 'Your provider removed it. Pick another source.',
        toast: 'The provider no longer has this video. Pick another source on the title page.',
      },
      unsupported: {
        title: 'This device cannot play this format',
        body: 'Pick another source for this title.',
        toast: 'This device cannot play this video. Pick another source on the title page.',
      },
      torrserver: {
        title: 'TorrServer did not answer',
        body: 'Torrents play through your TorrServer. Check that it is running and its address in Settings › Sources.',
        toast: 'TorrServer did not answer. Check that it is running and its address in Settings › Sources.',
      },
      'no-peers': {
        title: 'Nobody shares this torrent now',
        body: 'Pick another source, or try again later.',
        toast: 'Nobody shares this torrent now. Pick another source, or try again later.',
      },
      'no-sources': {
        title: 'Add a source to watch',
        body: 'Sources are added in Settings.',
        toast: 'Add a source in Settings to watch.',
      },
      'nothing-found': {
        title: 'None of your sources has this title',
        body: 'Pick a source on the title page, or add another source.',
        toast: 'None of your sources has this title. Add another source or pick one on the title page.',
      },
      unsure: {
        title: 'This may be a different title',
        body: 'Your sources have something close, but it may not be this title. Pick it on the title page if it is.',
        toast:
          'Your sources have something that may be a different title. Pick it on the title page if it is this one.',
      },
      limits: {
        title: 'Outside your quality limits',
        body: 'Your sources have it, outside what Settings › Playback lets play by itself. Pick a source on the title page.',
        toast:
          'What your sources have is outside the quality and size set in Settings › Playback. Pick it on the title page, or change the limits.',
      },
      'not-ready': {
        title: 'Your source is still loading',
        body: 'Its list of movies and series has not loaded yet. Try again in a moment.',
        toast: 'A source has not loaded its list of movies and series yet. Try again in a moment.',
      },
      'not-searched': {
        title: 'Your sources could not be searched',
        body: 'The title page shows why. Try again in a moment.',
        toast: 'Your sources could not be searched. See why on the title page, or try again in a moment.',
      },
      'in-use': {
        title: 'Your account is in use',
        body: 'Nothing was opened. Stop the stream on another device, or wait a few seconds, then try again.',
        toast:
          'Nothing was opened: your account is using all its streams. Stop one on another device or wait a few seconds, then try again.',
      },
    },
    channelFailures: {
      'not-found': {
        title: 'This channel is no longer available',
        body: 'Your provider removed it. Try again later, or pick another channel.',
      },
      unsupported: { title: 'This device cannot play this format', body: 'Pick another channel.' },
      network: { title: 'Your provider did not answer', body: 'Try again in a moment.' },
      unknown: {
        title: 'This channel did not play',
        body: 'This device may not play its format, or the server refused it. Try again later, or pick another channel.',
      },
      'unknown-shared': {
        title: 'This channel did not play',
        body: 'This device may not play its format, or your provider refused it: your account may be in use on another device, or still count the last stream. Wait a few seconds and try again, or pick another channel.',
      },
    },
    cannotPlay: { video: 'This device cannot play {name} video', audio: 'This device cannot play {name} audio' },
  },
  it: {
    failures: {
      refused: {
        title: 'Il server ha rifiutato questo video',
        body: 'Ha rifiutato il file o non ne ha inviato uno riproducibile. Scegli un’altra fonte o riprova più tardi.',
        toast:
          'Il server ha rifiutato questo video o non ne ha inviato uno riproducibile. Scegli un’altra fonte o riprova più tardi.',
      },
      'refused-shared': {
        title: 'Il provider ha rifiutato lo stream',
        body: 'Il tuo account potrebbe essere in uso su un altro dispositivo o contare ancora l’ultimo stream. Fermalo lì o attendi qualche secondo, poi riprova.',
        toast:
          'Il provider ha rifiutato lo stream: l’account potrebbe essere in uso su un altro dispositivo o contare ancora l’ultimo stream. Fermalo lì o attendi qualche secondo, poi riprova.',
      },
      unknown: {
        title: 'Questo video non è partito',
        body: 'Questo dispositivo potrebbe non riprodurre il suo formato, o il server lo ha rifiutato. Scegli un’altra fonte o riprova più tardi.',
        toast:
          'Questo video non è partito: questo dispositivo potrebbe non riprodurre il suo formato, o il server lo ha rifiutato. Scegli un’altra fonte o riprova più tardi.',
      },
      'unknown-shared': {
        title: 'Questo stream non è partito',
        body: 'Questo dispositivo potrebbe non riprodurre il suo formato, o il provider lo ha rifiutato: il tuo account potrebbe essere in uso su un altro dispositivo o contare ancora l’ultimo stream. Scegli un’altra fonte, o attendi qualche secondo e riprova.',
        toast:
          'Lo stream non è partito: questo dispositivo potrebbe non riprodurre il suo formato, o il provider lo ha rifiutato (l’account potrebbe essere in uso su un altro dispositivo o contare ancora l’ultimo stream). Riprova tra qualche secondo.',
      },
      busy: {
        title: 'L’app è in riproduzione in un’altra finestra',
        body: 'Chiudi l’altra scheda o finestra, poi riprova.',
        toast: 'Un’altra finestra dell’app sta ancora riproducendo. Chiudila e riprova.',
      },
      offline: {
        title: 'Sei offline',
        body: 'Controlla la connessione, poi riprova.',
        toast: 'Sei offline. Controlla la connessione e riprova.',
      },
      network: {
        title: 'Il provider non ha risposto',
        body: 'Riprova tra poco o scegli un’altra fonte.',
        toast: 'Il provider non ha risposto. Riprova tra poco.',
      },
      'not-found': {
        title: 'Questo video non è più disponibile',
        body: 'Il provider lo ha rimosso. Scegli un’altra fonte.',
        toast: 'Il provider non ha più questo video. Scegli un’altra fonte nella pagina del titolo.',
      },
      unsupported: {
        title: 'Questo dispositivo non può riprodurre questo formato',
        body: 'Scegli un’altra fonte per questo titolo.',
        toast: 'Questo dispositivo non può riprodurre questo video. Scegli un’altra fonte nella pagina del titolo.',
      },
      torrserver: {
        title: 'TorrServer non ha risposto',
        body: 'I torrent passano dal tuo TorrServer. Controlla che sia acceso e il suo indirizzo in Opzioni › Fonti.',
        toast: 'TorrServer non ha risposto. Controlla che sia acceso e il suo indirizzo in Opzioni › Fonti.',
      },
      'no-peers': {
        title: 'Nessuno condivide questo torrent ora',
        body: 'Scegli un’altra fonte o riprova più tardi.',
        toast: 'Nessuno condivide questo torrent ora. Scegli un’altra fonte o riprova più tardi.',
      },
      'no-sources': {
        title: 'Aggiungi una fonte per guardare',
        body: 'Le fonti si aggiungono in Opzioni.',
        toast: 'Aggiungi una fonte in Opzioni per guardare.',
      },
      'nothing-found': {
        title: 'Nessuna delle tue fonti ha questo titolo',
        body: 'Scegli una fonte nella pagina del titolo o aggiungine un’altra.',
        toast:
          'Nessuna delle tue fonti ha questo titolo. Aggiungi un’altra fonte o scegline una nella pagina del titolo.',
      },
      unsure: {
        title: 'Potrebbe essere un altro titolo',
        body: 'Le tue fonti hanno qualcosa di simile, ma non per forza questo. Sceglilo nella pagina del titolo se è lui.',
        toast:
          'Le tue fonti hanno qualcosa che potrebbe essere un altro titolo. Sceglilo nella pagina del titolo se è questo.',
      },
      limits: {
        title: 'Fuori dai tuoi limiti di qualità',
        body: 'Le tue fonti lo hanno, fuori da ciò che Opzioni › Riproduzione fa partire da solo. Scegli una fonte nella pagina del titolo.',
        toast:
          'Ciò che hanno le tue fonti è fuori dalla qualità e dalle dimensioni impostate in Opzioni › Riproduzione. Sceglilo nella pagina del titolo o cambia i limiti.',
      },
      'not-ready': {
        title: 'La fonte sta ancora caricando',
        body: 'Il suo elenco di film e serie non è ancora caricato. Riprova tra poco.',
        toast: 'Una fonte non ha ancora caricato il suo elenco di film e serie. Riprova tra poco.',
      },
      'not-searched': {
        title: 'Non è stato possibile cercare nelle tue fonti',
        body: 'La pagina del titolo mostra perché. Riprova tra poco.',
        toast: 'Non è stato possibile cercare nelle tue fonti. Vedi perché nella pagina del titolo o riprova tra poco.',
      },
      'in-use': {
        title: 'L’account è in uso',
        body: 'Non è stato aperto nulla. Ferma lo stream sull’altro dispositivo o attendi qualche secondo, poi riprova.',
        toast:
          'Non è stato aperto nulla: l’account usa già tutti i suoi stream. Fermane uno su un altro dispositivo o attendi qualche secondo, poi riprova.',
      },
    },
    channelFailures: {
      'not-found': {
        title: 'Questo canale non è più disponibile',
        body: 'Il provider lo ha rimosso. Riprova più tardi o scegli un altro canale.',
      },
      unsupported: { title: 'Questo dispositivo non può riprodurre questo formato', body: 'Scegli un altro canale.' },
      network: { title: 'Il provider non ha risposto', body: 'Riprova tra poco.' },
      unknown: {
        title: 'Questo canale non è partito',
        body: 'Questo dispositivo potrebbe non riprodurre il suo formato, o il server lo ha rifiutato. Riprova più tardi o scegli un altro canale.',
      },
      'unknown-shared': {
        title: 'Questo canale non è partito',
        body: 'Questo dispositivo potrebbe non riprodurre il suo formato, o il provider lo ha rifiutato: il tuo account potrebbe essere in uso su un altro dispositivo o contare ancora l’ultimo stream. Attendi qualche secondo e riprova, o scegli un altro canale.',
      },
    },
    cannotPlay: {
      video: 'Questo dispositivo non può riprodurre il video {name}',
      audio: 'Questo dispositivo non può riprodurre l’audio {name}',
    },
  },
};

/** Formats by the MIME type an engine names (PlayFailure.codec), spelled as the Audio panel spells them. */
const FORMATS: Readonly<Record<string, { kind: 'video' | 'audio'; name: string }>> = {
  'video/mpeg2': { kind: 'video', name: 'MPEG-2' },
  'video/mpeg': { kind: 'video', name: 'MPEG-1' },
  'video/avc': { kind: 'video', name: 'H.264' },
  'video/hevc': { kind: 'video', name: 'HEVC' },
  'video/dolby-vision': { kind: 'video', name: 'Dolby Vision' },
  'video/av01': { kind: 'video', name: 'AV1' },
  'video/x-vnd.on2.vp9': { kind: 'video', name: 'VP9' },
  'video/x-vnd.on2.vp8': { kind: 'video', name: 'VP8' },
  'video/wvc1': { kind: 'video', name: 'VC-1' },
  'video/mp4v-es': { kind: 'video', name: 'MPEG-4' },
  'video/3gpp': { kind: 'video', name: 'H.263' },
  'audio/mpeg': { kind: 'audio', name: 'MP3' },
  'audio/mpeg-l1': { kind: 'audio', name: 'MP1' },
  'audio/mpeg-l2': { kind: 'audio', name: 'MP2' },
  'audio/mp4a-latm': { kind: 'audio', name: 'AAC' },
  'audio/ac3': { kind: 'audio', name: 'AC3' },
  'audio/eac3': { kind: 'audio', name: 'E-AC3' },
  'audio/eac3-joc': { kind: 'audio', name: 'E-AC3' },
  'audio/ac4': { kind: 'audio', name: 'AC-4' },
  'audio/true-hd': { kind: 'audio', name: 'TrueHD' },
  'audio/vnd.dts': { kind: 'audio', name: 'DTS' },
  'audio/vnd.dts.hd': { kind: 'audio', name: 'DTS-HD' },
  'audio/vnd.dts.uhd': { kind: 'audio', name: 'DTS:X' },
  'audio/mhm1': { kind: 'audio', name: 'MPEG-H' },
  'audio/mha1': { kind: 'audio', name: 'MPEG-H' },
  'audio/opus': { kind: 'audio', name: 'Opus' },
  'audio/vorbis': { kind: 'audio', name: 'Vorbis' },
  'audio/flac': { kind: 'audio', name: 'FLAC' },
  'audio/alac': { kind: 'audio', name: 'ALAC' },
};

/** "This device cannot play MPEG-2 video": the format the device could not decode, by name; undefined for one without
 *  a name here (the message's own wording stays). */
export function cannotPlay(pt: PlayStrings, codec: string | undefined): string | undefined {
  const f = codec ? FORMATS[codec.toLowerCase()] : undefined;
  return f && pt.cannotPlay[f.kind].replace('{name}', f.name);
}
