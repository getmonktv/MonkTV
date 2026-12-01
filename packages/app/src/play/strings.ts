// What the user reads when playing stops: what happened, then what to do.
import type { Dict } from '../i18n';
import type { PlayMessage } from './controller';

export const playStrings: Dict<Record<PlayMessage, string>> = {
  en: {
    refused: 'The provider refused the stream. If another device is watching on this account, stop it and try again.',
    busy: 'Another window of the app is still playing. Close it and try again.',
    offline: 'You are offline. Check the connection and try again.',
    network: 'The provider did not answer. Try again in a moment.',
    'not-found': 'The provider no longer has this video. Pick another source on the title page.',
    unsupported: 'This device cannot play this video. Pick another source on the title page.',
    'no-sources': 'Add a source in Settings to watch.',
    'nothing-found': 'None of your sources has this title. Add another source or pick one on the title page.',
  },
  it: {
    refused: 'Il provider ha rifiutato lo stream. Se un altro dispositivo sta guardando con questo account, fermalo e riprova.',
    busy: 'Un’altra finestra dell’app sta ancora riproducendo. Chiudila e riprova.',
    offline: 'Sei offline. Controlla la connessione e riprova.',
    network: 'Il provider non ha risposto. Riprova tra poco.',
    'not-found': 'Il provider non ha più questo video. Scegli un’altra fonte nella pagina del titolo.',
    unsupported: 'Questo dispositivo non può riprodurre questo video. Scegli un’altra fonte nella pagina del titolo.',
    'no-sources': 'Aggiungi una fonte nelle Impostazioni per guardare.',
    'nothing-found': 'Nessuna delle tue fonti ha questo titolo. Aggiungi un’altra fonte o scegline una nella pagina del titolo.',
  },
};
