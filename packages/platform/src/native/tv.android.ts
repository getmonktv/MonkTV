// What Android TV builds add (EXPO_PUBLIC_TV=1; index.ts loads this file only there): the launcher's Watch Next row,
// a form typed on a phone (shown only on a TV: the build installs on phones too) and voice search.
import { Platform as RN } from 'react-native';
import type { PhoneInput } from '../types';

export { launcher } from './launcher';
export { speech } from './speech';
export const phoneInput: PhoneInput | undefined = RN.isTV
  ? { open: (form, onValues) => import('./phone-input').then((m) => m.phoneInput?.open(form, onValues)) }
  : undefined;
