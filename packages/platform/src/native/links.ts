// An add-on site's Install button opens a stremio:// link, which the system hands to the app (the scheme is in
// apps/native/app.config.ts). Linking delivers it, the one that started the app too.
import { Linking } from 'react-native';

const ADDON_LINK_RE = /^stremio:\/\//i;

/** The link that started the app is taken once per app, not again when the root remounts. */
let initialTaken = false;

export function onAddonLink(handler: (url: string) => void): () => void {
  const take = (url: string | null | undefined): void => {
    if (url && ADDON_LINK_RE.test(url)) handler(url);
  };
  if (!initialTaken) {
    initialTaken = true;
    Linking.getInitialURL().then(take, () => undefined);
  }
  const sub = Linking.addEventListener('url', (e) => take(e.url));
  return () => sub.remove();
}
