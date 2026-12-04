// Hisense VIDAA remotes: Back is Backspace (8; some send Escape, 27), media keys use the TV codes, CH± 427/428.
import { MEDIA_NAMES, NAV_CODES, NAV_NAMES, TV_CODES, type KeyMap } from './keys';

export const VIDAA_KEYS: KeyMap = {
  codes: {
    ...NAV_CODES,
    ...TV_CODES,
    8: 'back',
    27: 'back',
    427: 'chup',
    428: 'chdown',
    33: 'chup',
    34: 'chdown',
    179: 'playpause',
  },
  names: { ...NAV_NAMES, ...MEDIA_NAMES },
};
