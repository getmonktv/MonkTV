// Browser keyboards and media keys.
import { MEDIA_NAMES, NAV_CODES, NAV_NAMES, type KeyMap } from './keys';

export const WEB_KEYS: KeyMap = {
  codes: {
    ...NAV_CODES,
    27: 'back',
    8: 'back',
    33: 'chup',
    34: 'chdown',
    32: 'playpause',
    179: 'playpause',
    73: 'info',
    71: 'guide',
    77: 'menu',
    70: 'full',
  },
  names: {
    ...NAV_NAMES,
    ...MEDIA_NAMES,
    Escape: 'back',
    Backspace: 'back',
    ' ': 'playpause',
    i: 'info',
    g: 'guide',
    m: 'menu',
    f: 'full',
    ContextMenu: 'menu',
  },
};
