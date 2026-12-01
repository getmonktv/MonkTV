// Strings of the parental lock, shared by every screen (DESIGN §5.17).
export const accessStrings = {
  en: {
    locked: 'Locked',
    pinTitle: 'Parental PIN',
    pinHint: 'Enter the 4-digit PIN to show locked categories.',
    pinWrong: 'Wrong PIN',
    pinLockedOut: 'Too many wrong tries. Try again in a few minutes.',
    pinNotSet: 'Set a parental PIN in Settings to open locked categories.',
    cancel: 'Cancel',
    lockAgain: 'Lock again',
  },
  it: {
    locked: 'Bloccati',
    pinTitle: 'PIN parentale',
    pinHint: 'Inserisci il PIN di 4 cifre per mostrare le categorie bloccate.',
    pinWrong: 'PIN errato',
    pinLockedOut: 'Troppi tentativi errati. Riprova tra qualche minuto.',
    pinNotSet: 'Imposta un PIN parentale nelle Impostazioni per aprire le categorie bloccate.',
    cancel: 'Annulla',
    lockAgain: 'Blocca di nuovo',
  },
} as const;
