// BuildTarget of the native builds (DESIGN §5.9). One APK installs on phones and on TVs, so phone or TV is read once
// at start from the platform (Platform.isTV), not from the build. Native requests have no CORS and no forbidden headers.
import { Platform } from 'react-native';
import type { BuildTarget } from '@monktv/source-core';

// Same order as the TV builds: HLS first, then TS; the source's format setting and the connection rules still decide.
const common = { liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: true, corsApplies: false } as const;
const ios = Platform.OS === 'ios';
export const target: BuildTarget = Platform.isTV
  ? { id: ios ? 'tvos' : 'android-tv', ...common, deviceClass: 'tv' }
  : { id: ios ? 'ios' : 'android', ...common, deviceClass: 'phone' };
