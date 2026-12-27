// What the user reads when playing stops, in one table: the player's error screen (a title, and a line only when it
// adds something) and the few words a toast shows off the player (Home, TV, Search, a live preview).
import type { Dict } from '../i18n';
import type { PlayMessage } from './controller';

export interface Failure {
  title: string;
  /** Only what the title and the buttons under it do not say. */
  body?: string;
}

export interface PlayStrings {
  /** Each message on the player ('in-use' has none: it is the user's own Cancel, and the player closes). */
  failures: Record<Exclude<PlayMessage, 'in-use'>, Failure>;
  /** A channel cannot pick another source: on the player these replace the title wording. */
  channelFailures: Partial<Record<PlayMessage, Failure>>;
  /** A few words off the player: a channel that did not play (a toast, TV's preview), and Play with no source at all. */
  toasts: Partial<Record<PlayMessage, string>> & { unknown: string };
  /** 'unsupported' when the format that failed is known: the player's title, {name} its short name ('MPEG-2'). */
  cannotPlay: Record<'video' | 'audio', string>;
}

export const playStrings: Dict<PlayStrings> = {
  en: {
    failures: {
      refused: { title: 'The server refused this video' },
      'refused-shared': {
        title: 'Your provider refused the stream',
        body: 'Your account may be in use elsewhere.',
      },
      unknown: { title: 'This video did not play' },
      'unknown-shared': { title: 'This video did not play', body: 'Your account may be in use elsewhere.' },
      busy: { title: 'Already playing in another window', body: 'Close it, then try again.' },
      offline: { title: 'You are offline' },
      network: { title: 'Your provider did not answer' },
      'not-found': { title: 'This video is no longer available' },
      unsupported: { title: 'This device cannot play this format' },
      torrserver: { title: 'TorrServer did not answer', body: 'Check that it is running, and its address.' },
      'no-peers': { title: 'Nobody shares this torrent' },
      'no-sources': { title: 'Add a source to watch' },
      'nothing-found': { title: 'None of your sources has this title' },
      unsure: { title: 'Maybe another title', body: 'If it is the right one, pick it in the sources.' },
      limits: { title: 'No source within your quality limits' },
      'not-ready': { title: 'Your source is still loading' },
      'not-searched': { title: 'Your sources could not be searched' },
    },
    channelFailures: {
      refused: { title: 'This channel did not play' },
      'not-found': { title: 'This channel is no longer available' },
      unknown: { title: 'This channel did not play' },
      'unknown-shared': { title: 'This channel did not play', body: 'Your account may be in use elsewhere.' },
    },
    toasts: {
      unknown: 'This channel did not play',
      'unknown-shared': 'Your account may be in use elsewhere',
      'refused-shared': 'Your account may be in use elsewhere',
      busy: 'Already playing in another window',
      offline: 'You are offline',
      network: 'The provider did not answer',
      'not-found': 'Channel no longer available',
      unsupported: 'This device cannot play this channel',
      'in-use': 'Account in use',
      'no-sources': 'Add a source first',
    },
    cannotPlay: { video: 'This device cannot play {name} video', audio: 'This device cannot play {name} audio' },
  },
  it: {
    failures: {
      refused: { title: 'Il server ha rifiutato questo video' },
      'refused-shared': {
        title: 'Il provider ha rifiutato lo stream',
        body: 'Forse l’account è in uso altrove.',
      },
      unknown: { title: 'Questo video non è partito' },
      'unknown-shared': { title: 'Questo video non è partito', body: 'Forse l’account è in uso altrove.' },
      busy: { title: 'Stai già guardando in un’altra finestra', body: 'Chiudila, poi riprova.' },
      offline: { title: 'Sei offline' },
      network: { title: 'Il provider non ha risposto' },
      'not-found': { title: 'Questo video non è più disponibile' },
      unsupported: { title: 'Il dispositivo non legge questo formato' },
      torrserver: { title: 'TorrServer non ha risposto', body: 'Controlla che sia acceso e il suo indirizzo.' },
      'no-peers': { title: 'Nessuno condivide questo torrent' },
      'no-sources': { title: 'Aggiungi una fonte per guardare' },
      'nothing-found': { title: 'Nessuna delle tue fonti ha questo titolo' },
      unsure: { title: 'Forse un altro titolo', body: 'Se è quello giusto, sceglilo tra le fonti.' },
      limits: { title: 'Nessuna fonte entro i tuoi limiti di qualità' },
      'not-ready': { title: 'La fonte sta ancora caricando' },
      'not-searched': { title: 'Ricerca nelle fonti non riuscita' },
    },
    channelFailures: {
      refused: { title: 'Questo canale non è partito' },
      'not-found': { title: 'Questo canale non è più disponibile' },
      unknown: { title: 'Questo canale non è partito' },
      'unknown-shared': { title: 'Questo canale non è partito', body: 'Forse l’account è in uso altrove.' },
    },
    toasts: {
      unknown: 'Il canale non è partito',
      'unknown-shared': 'Forse l’account è in uso altrove',
      'refused-shared': 'Forse l’account è in uso altrove',
      busy: 'Stai già guardando in un’altra finestra',
      offline: 'Sei offline',
      network: 'Il provider non ha risposto',
      'not-found': 'Canale non più disponibile',
      unsupported: 'Il dispositivo non legge questo canale',
      'in-use': 'Account in uso',
      'no-sources': 'Prima aggiungi una fonte',
    },
    cannotPlay: {
      video: 'Il dispositivo non legge il video {name}',
      audio: 'Il dispositivo non legge l’audio {name}',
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
