// @tuo/meta-cinemeta: keyless Cinemeta MetaProvider, opt-in (DESIGN §4.1, §4.3). Skeleton (w0-scaffold).
import type { MetaProvider, MetaProviderEntry } from '@tuo/meta-core';

export interface CinemetaOptions { baseUrl?: string }

export function createCinemeta(o?: CinemetaOptions): MetaProvider {
  void o;
  throw new Error('not implemented: createCinemeta');
}

export const cinemetaEntry: MetaProviderEntry = {
  id: 'cinemeta',
  descriptor: { label: 'Cinemeta', needsKey: false, settings: [], secrets: [] },
  load(): Promise<MetaProvider> {
    throw new Error('not implemented: cinemetaEntry.load');
  },
};
