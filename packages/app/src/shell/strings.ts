import type { Dict } from '../i18n';
import type { SectionId } from './sections';

/** The account-in-use dialog: `recent` and `other` take {active} and {max}. */
interface InUseStrings {
  title: string;
  recent: string;
  other: string;
  retry: string;
  open: string;
  cancel: string;
  hint: string;
}

/** The profile picker. `enter` takes {name}. */
interface ProfileStrings {
  title: string;
  main: string;
  kids: string;
  locked: string;
  enter: string;
  add: string;
  addTitle: string;
  name: string;
  nameNeeded: string;
  create: string;
  cancel: string;
  chooseAvatar: string;
  categories: Record<'animals' | 'characters' | 'media' | 'nature', string>;
  /** An avatar's name for assistive technology, before its number. */
  avatar: string;
  noAvatar: string;
  uploadPhoto: string;
  changePhoto: string;
  removePhoto: string;
  noPicker: string;
  photoFailed: string;
}

/** The PIN dialog (a profile's, adult content's). */
interface PinStrings {
  label: string;
  ok: string;
  cancel: string;
  wrong: string;
  shape: string;
}

/** `tabs`: the short names under a phone's bottom tabs. `back` and `close`: the header buttons (a11y).
 *  `searchEverything`: the one Search (the phone bar's round button, the rail's label). `sheetHint`: a sheet's
 *  grabber (a11y hint). */
export const shellStrings: Dict<{
  sections: Record<SectionId, string>;
  tabs: Record<SectionId, string>;
  /** The exit dialog of TVs that ask (Samsung, LG, Hisense). */
  exitTitle: string;
  exitLeave: string;
  exitCancel: string;
  loading: string;
  back: string;
  close: string;
  /** The screen when a part of the app failed: it stopped what played and can start again. */
  crash: { title: string; body: string; restart: string };
  /** A one-time hint's label, and the note that it shows only once. */
  tip: string;
  tipOnce: string;
  searchEverything: string;
  /** The Cards layout's top bar: its Search pill. */
  barSearch: string;
  /** The one-time hint of a phone's pull-down to Search. */
  pullSearch: string;
  sheetHint: string;
  showPassword: string;
  hidePassword: string;
  /** The search field's microphone: its label, the placeholder while it listens, and why it gave no words. */
  voice: { label: string; listening: string; denied: string; noSpeech: string; failed: string };
  inUse: InUseStrings;
  profiles: ProfileStrings;
  pin: PinStrings;
}> = {
  en: {
    sections: {
      home: 'Home',
      browse: 'Browse',
      movies: 'Movies',
      series: 'Series',
      library: 'Library',
      tv: 'TV',
      search: 'Search',
      settings: 'Settings',
    },
    tabs: {
      home: 'Home',
      browse: 'Browse',
      movies: 'Movies',
      series: 'Series',
      library: 'Library',
      tv: 'TV',
      search: 'Search',
      settings: 'Settings',
    },
    exitTitle: 'Leave MonkTV?',
    exitLeave: 'Exit',
    exitCancel: 'Cancel',
    loading: 'Loading',
    back: 'Back',
    close: 'Close',
    crash: { title: 'Something went wrong', body: 'What was playing has stopped.', restart: 'Start again' },
    tip: 'Tip',
    tipOnce: 'Shown only this once',
    searchEverything: 'Search',
    barSearch: 'Search',
    pullSearch: 'Pull a page down from its top to search.',
    sheetHint: 'Swipe down to close',
    showPassword: 'Show the password',
    hidePassword: 'Hide the password',
    voice: {
      label: 'Search by voice',
      listening: 'Speak now…',
      denied: 'The microphone is not allowed. Allow it in the settings of the device or browser.',
      noSpeech: 'Nothing was heard. Press the microphone and speak.',
      failed: 'Voice search is not available now.',
    },
    inUse: {
      title: 'Your account looks busy',
      recent:
        'Your provider counts {active} of {max} streams in use. It is probably the one you just left: providers keep counting a stream for a few seconds after it stops.',
      other:
        'Your provider counts {active} of {max} streams in use: someone may be watching on another device. Opening anyway may stop their stream, or the provider may refuse it.',
      retry: 'Try again',
      open: 'Open anyway',
      cancel: 'Cancel',
      hint: 'You can turn this check off in Settings › Playback.',
    },
    profiles: {
      title: 'Who’s watching?',
      main: 'Me',
      kids: 'Kids',
      locked: 'Locked with a PIN',
      enter: 'PIN of {name}',
      add: 'Add profile',
      addTitle: 'New profile',
      name: 'Name',
      nameNeeded: 'Give it a name.',
      create: 'Create',
      cancel: 'Cancel',
      chooseAvatar: 'Choose an avatar',
      categories: { animals: 'Animals', characters: 'Characters', media: 'Media', nature: 'Nature' },
      avatar: 'Avatar',
      noAvatar: 'No avatar: the initial',
      uploadPhoto: 'Upload photo',
      changePhoto: 'Change photo',
      removePhoto: 'Remove photo',
      noPicker: 'This device has no photo picker. Choose an avatar instead.',
      photoFailed: 'No photo could be opened. Choose an avatar instead.',
    },
    pin: { label: 'PIN', ok: 'OK', cancel: 'Cancel', wrong: 'That PIN is not right.', shape: 'Use 4 to 8 digits.' },
  },
  it: {
    sections: {
      home: 'Home',
      browse: 'Sfoglia',
      movies: 'Film',
      series: 'Serie',
      library: 'Libreria',
      tv: 'TV',
      search: 'Cerca',
      settings: 'Opzioni',
    },
    tabs: {
      home: 'Home',
      browse: 'Sfoglia',
      movies: 'Film',
      series: 'Serie',
      library: 'Libreria',
      tv: 'TV',
      search: 'Cerca',
      settings: 'Opzioni',
    },
    exitTitle: 'Uscire da MonkTV?',
    exitLeave: 'Esci',
    exitCancel: 'Annulla',
    loading: 'Caricamento',
    back: 'Indietro',
    close: 'Chiudi',
    crash: {
      title: 'Qualcosa è andato storto',
      body: 'Quello che stavi guardando si è fermato.',
      restart: 'Ricomincia',
    },
    tip: 'Suggerimento',
    tipOnce: 'Lo vedi solo questa volta',
    searchEverything: 'Cerca',
    barSearch: 'Cerca',
    pullSearch: 'Tira giù una pagina dalla cima per cercare.',
    sheetHint: 'Scorri verso il basso per chiudere',
    showPassword: 'Mostra la password',
    hidePassword: 'Nascondi la password',
    voice: {
      label: 'Cerca con la voce',
      listening: 'Parla ora…',
      denied: 'Il microfono non è consentito. Consentilo nelle impostazioni del dispositivo o del browser.',
      noSpeech: 'Non si è sentito nulla. Premi il microfono e parla.',
      failed: 'La ricerca vocale non è disponibile ora.',
    },
    inUse: {
      title: 'L’account sembra occupato',
      recent:
        'Il provider conta {active} stream su {max} in uso. Probabilmente è quello che hai appena lasciato: i provider lo contano ancora per qualche secondo dopo lo stop.',
      other:
        'Il provider conta {active} stream su {max} in uso: qualcuno potrebbe guardare su un altro dispositivo. Aprendo comunque potresti interrompere la sua visione, oppure il provider potrebbe rifiutare.',
      retry: 'Riprova',
      open: 'Apri comunque',
      cancel: 'Annulla',
      hint: 'Puoi disattivare questo controllo in Opzioni › Riproduzione.',
    },
    profiles: {
      title: 'Chi guarda?',
      main: 'Io',
      kids: 'Bambini',
      locked: 'Protetto da PIN',
      enter: 'PIN di {name}',
      add: 'Aggiungi profilo',
      addTitle: 'Nuovo profilo',
      name: 'Nome',
      nameNeeded: 'Dagli un nome.',
      create: 'Crea',
      cancel: 'Annulla',
      chooseAvatar: 'Scegli un avatar',
      categories: { animals: 'Animali', characters: 'Personaggi', media: 'Media', nature: 'Natura' },
      avatar: 'Avatar',
      noAvatar: 'Nessun avatar: l’iniziale',
      uploadPhoto: 'Carica foto',
      changePhoto: 'Cambia foto',
      removePhoto: 'Rimuovi foto',
      noPicker: 'Questo dispositivo non ha un selettore di foto. Scegli un avatar.',
      photoFailed: 'Non è stato possibile aprire una foto. Scegli un avatar.',
    },
    pin: { label: 'PIN', ok: 'OK', cancel: 'Annulla', wrong: 'Il PIN non è corretto.', shape: 'Usa da 4 a 8 cifre.' },
  },
};
