// What the user reads when playing stops, in one table: the player's error screen (a title, then what to do) and the
// one line a toast shows off the player (Home, TV, Search, a live preview).
import type { Dict } from '../i18n';
import type { PlayMessage } from './controller';

export interface Failure {
  title: string;
  body: string;
}

export interface PlayStrings {
  /** Each message on the player: a title, then what to do. */
  failures: Record<PlayMessage, Failure>;
  /** A channel cannot pick another source: on the player these replace the title wording. */
  channelFailures: Partial<Record<PlayMessage, Failure>>;
  /** One line off the player: a channel that did not play (a toast, TV's preview), and Play with no source at all. */
  toasts: Partial<Record<PlayMessage, string>> & { unknown: string };
  /** 'unsupported' when the format that failed is known: the player's title, {name} its short name ('MPEG-2'). */
  cannotPlay: Record<'video' | 'audio', string>;
}

export const playStrings: Dict<PlayStrings> = {
  en: {
    failures: {
      refused: {
        title: 'The server refused this video',
        body: 'Pick another source, or try again later.',
      },
      'refused-shared': {
        title: 'Your provider refused the stream',
        body: 'Your account may be in use on another device, or still closing the last stream. Try again in a few seconds.',
      },
      unknown: {
        title: 'This video did not play',
        body: 'The format may not be supported, or the server refused it. Pick another source, or try again later.',
      },
      'unknown-shared': {
        title: 'This stream did not play',
        body: 'The format may not be supported, or your account may be in use on another device. Pick another source, or try again in a few seconds.',
      },
      busy: {
        title: 'MonkTV is playing in another window',
        body: 'Close the other tab or window, then try again.',
      },
      offline: { title: 'You are offline', body: 'Check the connection, then try again.' },
      network: { title: 'Your provider did not answer', body: 'Try again in a moment, or pick another source.' },
      'not-found': {
        title: 'This video is no longer available',
        body: 'Your provider removed it. Pick another source.',
      },
      unsupported: {
        title: 'This device cannot play this format',
        body: 'Pick another source for this title.',
      },
      torrserver: {
        title: 'TorrServer did not answer',
        body: 'Check that it is running, and its address in Settings › Sources.',
      },
      'no-peers': {
        title: 'Nobody is sharing this torrent',
        body: 'Pick another source, or try again later.',
      },
      'no-sources': { title: 'Add a source to watch', body: 'Sources are added in Settings.' },
      'nothing-found': {
        title: 'None of your sources has this title',
        body: 'Add another source, or check back later.',
      },
      unsure: {
        title: 'This may be a different title',
        body: 'Your sources have something similar. If it is the right one, pick it on the title page.',
      },
      limits: {
        title: 'Outside your quality limits',
        body: 'Your sources have it, but not within the limits in Settings › Playback. Pick a source on the title page.',
      },
      'not-ready': {
        title: 'Your source is still loading',
        body: 'Its movies and series are not here yet. Try again in a moment.',
      },
      'not-searched': {
        title: 'Your sources could not be searched',
        body: 'The title page shows why. Try again in a moment.',
      },
      'in-use': {
        title: 'Your account is in use',
        body: 'Stop the stream on the other device, or try again in a few seconds.',
      },
    },
    channelFailures: {
      refused: { title: 'This channel did not play', body: 'Try again later, or pick another channel.' },
      'not-found': {
        title: 'This channel is no longer available',
        body: 'Your provider removed it. Pick another channel.',
      },
      unsupported: { title: 'This device cannot play this format', body: 'Pick another channel.' },
      network: { title: 'Your provider did not answer', body: 'Try again in a moment.' },
      unknown: {
        title: 'This channel did not play',
        body: 'The format may not be supported, or the server refused it. Try again later, or pick another channel.',
      },
      'unknown-shared': {
        title: 'This channel did not play',
        body: 'The format may not be supported, or your account may be in use on another device. Try again in a few seconds, or pick another channel.',
      },
    },
    toasts: {
      unknown: 'This channel did not play. Try again later.',
      'unknown-shared': 'It did not play: your account may be in use elsewhere.',
      'refused-shared': 'It did not play: your account may be in use elsewhere.',
      busy: 'Another MonkTV window is playing. Close it and try again.',
      offline: 'You are offline. Check the connection and try again.',
      network: 'The provider did not answer. Try again in a moment.',
      'not-found': 'The provider no longer has this channel.',
      unsupported: 'This device cannot play this channel.',
      'in-use': 'Account in use. Stop the other stream, or try again in a few seconds.',
      'no-sources': 'Add a source in Settings to watch.',
    },
    cannotPlay: { video: 'This device cannot play {name} video', audio: 'This device cannot play {name} audio' },
  },
  it: {
    failures: {
      refused: {
        title: 'Il server ha rifiutato questo video',
        body: 'Scegli un’altra fonte o riprova più tardi.',
      },
      'refused-shared': {
        title: 'Il provider ha rifiutato lo stream',
        body: 'Forse l’account è in uso su un altro dispositivo o sta ancora chiudendo l’ultimo stream. Riprova tra qualche secondo.',
      },
      unknown: {
        title: 'Questo video non è partito',
        body: 'Forse il formato non è supportato o il server lo ha rifiutato. Scegli un’altra fonte o riprova più tardi.',
      },
      'unknown-shared': {
        title: 'Questo stream non è partito',
        body: 'Forse il formato non è supportato o l’account è in uso su un altro dispositivo. Scegli un’altra fonte o riprova tra qualche secondo.',
      },
      busy: {
        title: 'MonkTV è in riproduzione in un’altra finestra',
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
      torrserver: {
        title: 'TorrServer non ha risposto',
        body: 'Controlla che sia acceso e il suo indirizzo in Impostazioni › Fonti.',
      },
      'no-peers': {
        title: 'Nessuno sta condividendo questo torrent',
        body: 'Scegli un’altra fonte o riprova più tardi.',
      },
      'no-sources': { title: 'Aggiungi una fonte per guardare', body: 'Le fonti si aggiungono nelle Impostazioni.' },
      'nothing-found': {
        title: 'Nessuna delle tue fonti ha questo titolo',
        body: 'Aggiungi un’altra fonte o riprova più tardi.',
      },
      unsure: {
        title: 'Potrebbe essere un altro titolo',
        body: 'Le tue fonti hanno qualcosa di simile. Se è quello giusto, sceglilo nella pagina del titolo.',
      },
      limits: {
        title: 'Fuori dai tuoi limiti di qualità',
        body: 'Le tue fonti lo hanno, ma non entro i limiti in Impostazioni › Riproduzione. Scegli una fonte nella pagina del titolo.',
      },
      'not-ready': {
        title: 'La fonte sta ancora caricando',
        body: 'I suoi film e le sue serie non ci sono ancora. Riprova tra poco.',
      },
      'not-searched': {
        title: 'Non è stato possibile cercare nelle tue fonti',
        body: 'La pagina del titolo mostra perché. Riprova tra poco.',
      },
      'in-use': {
        title: 'L’account è in uso',
        body: 'Ferma lo stream sull’altro dispositivo o riprova tra qualche secondo.',
      },
    },
    channelFailures: {
      refused: { title: 'Questo canale non è partito', body: 'Riprova più tardi o scegli un altro canale.' },
      'not-found': {
        title: 'Questo canale non è più disponibile',
        body: 'Il provider lo ha rimosso. Scegli un altro canale.',
      },
      unsupported: { title: 'Questo dispositivo non può riprodurre questo formato', body: 'Scegli un altro canale.' },
      network: { title: 'Il provider non ha risposto', body: 'Riprova tra poco.' },
      unknown: {
        title: 'Questo canale non è partito',
        body: 'Forse il formato non è supportato o il server lo ha rifiutato. Riprova più tardi o scegli un altro canale.',
      },
      'unknown-shared': {
        title: 'Questo canale non è partito',
        body: 'Forse il formato non è supportato o l’account è in uso su un altro dispositivo. Riprova tra qualche secondo o scegli un altro canale.',
      },
    },
    toasts: {
      unknown: 'Il canale non è partito. Riprova più tardi.',
      'unknown-shared': 'Non è partito: forse l’account è in uso altrove.',
      'refused-shared': 'Non è partito: forse l’account è in uso altrove.',
      busy: 'Un’altra finestra di MonkTV è in riproduzione. Chiudila e riprova.',
      offline: 'Sei offline. Controlla la connessione e riprova.',
      network: 'Il provider non ha risposto. Riprova tra poco.',
      'not-found': 'Il provider non ha più questo canale.',
      unsupported: 'Questo dispositivo non può riprodurre questo canale.',
      'in-use': 'Account in uso. Ferma l’altro stream o riprova tra qualche secondo.',
      'no-sources': 'Aggiungi una fonte nelle Impostazioni per guardare.',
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
