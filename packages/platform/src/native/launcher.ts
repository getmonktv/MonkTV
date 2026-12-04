// Android TV builds only (native/index.ts loads this file when EXPO_PUBLIC_TV is set): the launcher's Watch Next row
// through WatchNextModule.kt (packages/platform/android, linked in TV builds only). A card starts the app's
// own activity with a monktv://title/<id> link (an explicit intent: no other app gets it), which Linking delivers.
import { requireOptionalNativeModule } from 'expo';
import { Linking } from 'react-native';
import type { Launcher, LauncherItem } from '../types';

const LINK = 'monktv://title/';

/** The title id of a card's link; undefined for any other link (any app may start the activity with one). */
export function titleIdOf(url: string | null | undefined): string | undefined {
  if (!url || url.indexOf(LINK) !== 0) return undefined;
  try {
    return decodeURIComponent(url.slice(LINK.length)) || undefined;
  } catch {
    return undefined;
  }
}

const native = requireOptionalNativeModule<{
  /** The device has the TV provider (an Android TV or Google TV launcher), not a phone running the TV build. */
  supported: boolean;
  publish(items: (LauncherItem & { link: string })[]): Promise<void>;
}>('WatchNext');

/** The link that started the app is taken once per app, not again when the root remounts. */
let initialTaken = false;

export const launcher: Launcher | undefined = native?.supported
  ? {
      publish: (items) => native.publish(items.map((i) => ({ ...i, link: LINK + encodeURIComponent(i.id) }))),
      onOpen(handler) {
        const take = (url: string | null | undefined): void => {
          const id = titleIdOf(url);
          if (id) handler(id);
        };
        if (!initialTaken) {
          initialTaken = true;
          Linking.getInitialURL().then(take, () => undefined);
        }
        const sub = Linking.addEventListener('url', (e) => take(e.url));
        return () => sub.remove();
      },
    }
  : undefined;
