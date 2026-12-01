// LG remotes: webOS delivers these without registration.
import { MEDIA_NAMES, NAV_CODES, NAV_NAMES, TV_CODES, type KeyMap } from './keys';

export const WEBOS_KEYS: KeyMap = {
  codes: { ...NAV_CODES, ...TV_CODES, 461: 'back', 33: 'chup', 34: 'chdown' },
  names: { ...NAV_NAMES, ...MEDIA_NAMES, GoBack: 'back' },
};
