// UI strings of the Onboarding screen (DESIGN §5.17: {it, en}). The add-source form and its outcome messages come
// from screens/settings/strings.ts, shared with Settings.

const en = {
  welcome: 'Welcome',
  chooseLanguage: 'Choose your language',
  disclaimer: 'This app does not include any channels or content: bring your own playlist or IPTV account.',
  continue: 'Continue',
  stepSource: 'Add your first source',
  stepMeta: 'Extra information about films and series',
  cinemetaTitle: 'Cinemeta (optional)',
  cinemetaAccept: 'Turn on Cinemeta',
  cinemetaDecline: 'Not now',
  cinemetaOn: 'Cinemeta is on. You can turn it off in Settings.',
  cinemetaOff: 'Cinemeta stays off. You can turn it on later in Settings.',
  tmdbTitle: 'TMDB (optional)',
  tmdbHint: 'With your own TMDB API key, titles and plots are shown in your language. You can add it later in Settings.',
  finish: 'Start watching',
  skip: 'Skip',
};

export type OnboardingStrings = { readonly [K in keyof typeof en]: string };

const it: OnboardingStrings = {
  welcome: 'Benvenuto',
  chooseLanguage: 'Scegli la lingua',
  disclaimer: 'Questa app non include canali né contenuti: usa la tua playlist o il tuo account IPTV.',
  continue: 'Continua',
  stepSource: 'Aggiungi la prima sorgente',
  stepMeta: 'Informazioni aggiuntive su film e serie',
  cinemetaTitle: 'Cinemeta (facoltativo)',
  cinemetaAccept: 'Attiva Cinemeta',
  cinemetaDecline: 'Non ora',
  cinemetaOn: 'Cinemeta è attivo. Puoi disattivarlo nelle Impostazioni.',
  cinemetaOff: 'Cinemeta resta disattivato. Puoi attivarlo più tardi nelle Impostazioni.',
  tmdbTitle: 'TMDB (facoltativo)',
  tmdbHint: 'Con una tua chiave API di TMDB, titoli e trame vengono mostrati nella tua lingua. Puoi aggiungerla più tardi nelle Impostazioni.',
  finish: 'Inizia a guardare',
  skip: 'Salta',
};

export const strings: { readonly it: OnboardingStrings; readonly en: OnboardingStrings } = { it, en };
