// What the user reads when playing stops: what happened, then what to do.
import type { Dict } from '../i18n';
import type { PlayMessage } from './controller';

export const playStrings: Dict<Record<PlayMessage, string>> = {
  en: {
    refused: 'The server refused this video, or did not send one that plays. Pick another source, or try again later.',
    'refused-shared':
      'The provider refused the stream: the account may be in use on another device, or still counts the last stream. Stop it there, or wait a few seconds, then try again.',
    busy: 'Another window of the app is still playing. Close it and try again.',
    offline: 'You are offline. Check the connection and try again.',
    network: 'The provider did not answer. Try again in a moment.',
    'not-found': 'The provider no longer has this video. Pick another source on the title page.',
    unsupported: 'This device cannot play this video. Pick another source on the title page.',
    'no-sources': 'Add a source in Settings to watch.',
    'nothing-found': 'None of your sources has this title. Add another source or pick one on the title page.',
    unsure: 'Your sources have something that may be a different title. Pick it on the title page if it is this one.',
    limits:
      'What your sources have is outside the quality and size set in Settings › Playback. Pick it on the title page, or change the limits.',
    'not-ready': 'A source has not loaded its list of movies and series yet. Try again in a moment.',
    'not-searched': 'Your sources could not be searched. See why on the title page, or try again in a moment.',
    'in-use':
      'Nothing was opened: your account is using all its streams. Stop one on another device or wait a few seconds, then try again.',
  },
  it: {
    refused:
      'Il server ha rifiutato questo video o non ne ha inviato uno riproducibile. Scegli un’altra fonte o riprova più tardi.',
    'refused-shared':
      'Il provider ha rifiutato lo stream: l’account potrebbe essere in uso su un altro dispositivo o contare ancora l’ultimo stream. Fermalo lì o attendi qualche secondo, poi riprova.',
    busy: 'Un’altra finestra dell’app sta ancora riproducendo. Chiudila e riprova.',
    offline: 'Sei offline. Controlla la connessione e riprova.',
    network: 'Il provider non ha risposto. Riprova tra poco.',
    'not-found': 'Il provider non ha più questo video. Scegli un’altra fonte nella pagina del titolo.',
    unsupported: 'Questo dispositivo non può riprodurre questo video. Scegli un’altra fonte nella pagina del titolo.',
    'no-sources': 'Aggiungi una fonte in Opzioni per guardare.',
    'nothing-found':
      'Nessuna delle tue fonti ha questo titolo. Aggiungi un’altra fonte o scegline una nella pagina del titolo.',
    unsure:
      'Le tue fonti hanno qualcosa che potrebbe essere un altro titolo. Sceglilo nella pagina del titolo se è questo.',
    limits:
      'Ciò che hanno le tue fonti è fuori dalla qualità e dalle dimensioni impostate in Opzioni › Riproduzione. Sceglilo nella pagina del titolo o cambia i limiti.',
    'not-ready': 'Una fonte non ha ancora caricato il suo elenco di film e serie. Riprova tra poco.',
    'not-searched':
      'Non è stato possibile cercare nelle tue fonti. Vedi perché nella pagina del titolo o riprova tra poco.',
    'in-use':
      'Non è stato aperto nulla: l’account usa già tutti i suoi stream. Fermane uno su un altro dispositivo o attendi qualche secondo, poi riprova.',
  },
};
