// What Android TV builds add (EXPO_PUBLIC_TV=1; index.ts loads this file only there): the launcher's Watch Next row,
// a form typed on a phone (shown only on a TV: the build installs on phones too), voice search and the system's photo
// picker, as ARVIO tries it on a TV (many have none: the picker rejects and the app says so).
import { Platform as RN } from 'react-native';
import type { PhoneInput } from '../types';
import { photoPicker } from './photo';

export { launcher } from './launcher';
export { speech } from './speech';

/** On a TV the centre of the photo, no editor (a phone with this build gets the editor). */
export const pickPhoto = photoPicker(!RN.isTV);
export const phoneInput: PhoneInput | undefined = RN.isTV
  ? { open: (form, onValues) => import('./phone-input').then((m) => m.phoneInput?.open(form, onValues)) }
  : undefined;
