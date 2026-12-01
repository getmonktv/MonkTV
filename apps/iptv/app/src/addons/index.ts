// Add-ons: the part that starts with the app. The protocol client and everything else is in ./runtime, loaded with the
// first use. Nothing here makes a request.
import type { FetchLike } from '@monktv/source-core';
import type { AddonRuntime, AddonService, AppServices } from '../contracts';
import type { ShellSettings } from '../settings/backend';
import { savedAddons } from './saved';

export interface AddonOptions {
  services(): AppServices;
  settings: Pick<ShellSettings, 'get' | 'set'> & { secrets: ShellSettings['secrets'] };
  /** Settles when the saved secrets were read. */
  hydrated: Promise<unknown>;
  fetch: FetchLike;
  pageProtocol?: string;
}

export function createAddons(o: AddonOptions): AddonService {
  let runtime: Promise<AddonRuntime> | undefined;
  const load = (): Promise<AddonRuntime> => {
    if (!runtime) {
      runtime = import('./runtime').then((m) => m.createAddonRuntime(o));
      runtime.catch(() => { runtime = undefined; });       // the next use tries again
    }
    return runtime;
  };
  // With saved add-ons it loads now: it masks their URLs in the logs. Still no request.
  void o.hydrated.then(() => (savedAddons(o.settings).length ? load() : undefined)).catch(() => undefined);
  return { load };
}
