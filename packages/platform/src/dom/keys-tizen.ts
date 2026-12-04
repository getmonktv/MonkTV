// Samsung remotes.
import { MEDIA_NAMES, NAV_CODES, NAV_NAMES, TV_CODES, type KeyMap } from './keys';

export const TIZEN_KEYS: KeyMap = {
  codes: {
    ...NAV_CODES,
    ...TV_CODES,
    10009: 'back',
    427: 'chup',
    428: 'chdown',
    10252: 'playpause',
    10233: 'next',
    10232: 'prev',
  },
  names: { ...NAV_NAMES, ...MEDIA_NAMES, XF86Back: 'back', Info: 'info', Guide: 'guide' },
};

/** tizen.tvinputdevice names to register; arrows, OK and Back need none. */
export const TIZEN_REGISTER = [
  'ChannelUp',
  'ChannelDown',
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'Info',
  'Guide',
  'MediaPlayPause',
  'MediaPlay',
  'MediaPause',
  'MediaFastForward',
  'MediaRewind',
  'MediaStop',
  'MediaTrackNext',
  'MediaTrackPrevious',
];
