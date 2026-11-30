// What add-ons say in the title page and in Settings (DESIGN §5.17). Both locales carry the same keys.
import type { AddonFailure } from '../contracts';
import { fmt } from '../screens/text';

export const addonStrings = {
  en: {
    disclosure: 'Each add-on that you install receives the id of the title you search for (with the season and episode) and your IP address. Add-ons are run by other people: install only those you trust.',
    retryAt: 'Try again after {t}.',
    'invalid-url': 'This is not a valid address.',
    'unsupported-scheme': 'Only http, https and stremio:// addresses can be used.',
    userinfo: 'An address with a user name or password before the host cannot be used.',
    'not-a-manifest': 'The address of an add-on ends with /manifest.json.',
    network: 'The add-on cannot be reached.',
    cors: 'The add-on cannot be reached, or it does not allow this app (CORS). A browser does not tell which.',
    'mixed-content': 'This app is on https: it cannot use an http add-on.',
    timeout: 'The add-on took too long to answer.',
    'http-status': 'The add-on answered with error {status}.',
    'too-large': 'The answer of the add-on is too large.',
    'invalid-json': 'The answer of the add-on cannot be read.',
    'invalid-answer': 'The answer of the add-on cannot be read.',
    cooldown: 'The add-on refused the last request.',
    aborted: 'Stopped.',
    'invalid-manifest': 'The manifest of the add-on is not valid.',
    'needs-configuration': 'This add-on must be configured first. Its page gives a new address: add that one here.',
    'not-accepted': 'First read and accept what add-ons receive.',
    already: 'This add-on is already in the list.',
    conflict: 'This address cannot be told apart from that of another add-on. Remove the other one first.',
    'missing-url': 'The address of this add-on is no longer saved. Add it again in Settings.',
    storage: 'It could not be saved on this device.',
  },
  it: {
    disclosure: 'Ogni add-on che installi riceve l’id del titolo che cerchi (con stagione ed episodio) e il tuo indirizzo IP. Gli add-on sono gestiti da altre persone: installa solo quelli di cui ti fidi.',
    retryAt: 'Riprova dopo le {t}.',
    'invalid-url': 'Questo indirizzo non è valido.',
    'unsupported-scheme': 'Si possono usare solo indirizzi http, https e stremio://.',
    userinfo: 'Un indirizzo con nome utente o password prima dell’host non si può usare.',
    'not-a-manifest': 'L’indirizzo di un add-on finisce con /manifest.json.',
    network: 'L’add-on non è raggiungibile.',
    cors: 'L’add-on non è raggiungibile, oppure non permette questa app (CORS). Il browser non dice quale dei due.',
    'mixed-content': 'Questa app è su https: non può usare un add-on http.',
    timeout: 'L’add-on ci ha messo troppo a rispondere.',
    'http-status': 'L’add-on ha risposto con l’errore {status}.',
    'too-large': 'La risposta dell’add-on è troppo grande.',
    'invalid-json': 'La risposta dell’add-on non si può leggere.',
    'invalid-answer': 'La risposta dell’add-on non si può leggere.',
    cooldown: 'L’add-on ha rifiutato l’ultima richiesta.',
    aborted: 'Interrotto.',
    'invalid-manifest': 'Il manifest dell’add-on non è valido.',
    'needs-configuration': 'Questo add-on va prima configurato. La sua pagina dà un nuovo indirizzo: aggiungi quello qui.',
    'not-accepted': 'Prima leggi e accetta che cosa ricevono gli add-on.',
    already: 'Questo add-on è già nella lista.',
    conflict: 'Questo indirizzo non si distingue da quello di un altro add-on. Prima rimuovi l’altro.',
    'missing-url': 'L’indirizzo di questo add-on non è più salvato. Aggiungilo di nuovo nelle Impostazioni.',
    storage: 'Non è stato possibile salvarlo su questo dispositivo.',
  },
} as const;

const two = (n: number): string => (n < 10 ? `0${n}` : String(n));
/** A reason the user can read, with the time of the next try. */
export function failureText(f: AddonFailure, locale: 'it' | 'en'): string {
  const s = addonStrings[locale];
  const text = fmt(s[f.reason], { status: f.status ?? '' });
  if (f.retryAt === undefined) return text;
  const d = new Date(Math.ceil(f.retryAt / 60_000) * 60_000);
  return `${text} ${fmt(s.retryAt, { t: `${two(d.getHours())}:${two(d.getMinutes())}` })}`;
}
