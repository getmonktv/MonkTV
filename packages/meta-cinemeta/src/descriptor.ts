// @monktv/meta-cinemeta/descriptor: the registry entry of the Cinemeta provider (DESIGN §4.1, §4.3). Pure and tiny: the client
// loads only through `load()` (a dynamic import of the root entry), so the opt-in provider costs nothing until enabled.
import type { MetaProviderDescriptor, MetaProviderEntry } from '@monktv/meta-core';

export const CINEMETA_DISCLOSURE = 'Cinemeta is a free community service run for Stremio. When it is on, the IMDb ids of the titles you open ' +
  'are sent to it. It has no service guarantee and its data is in English only.';

export const cinemetaDescriptor: MetaProviderDescriptor = {
  label: 'Cinemeta', needsKey: false, settings: [], secrets: [], optIn: true, disclosure: CINEMETA_DISCLOSURE,
};

export const cinemetaEntry: MetaProviderEntry = {
  id: 'cinemeta',
  descriptor: cinemetaDescriptor,
  load: () => import('./index').then((m) => m.createCinemeta()),
};
