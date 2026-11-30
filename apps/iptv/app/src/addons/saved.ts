// The saved add-ons, as the settings hold them: public facts only. Small: it is part of the startup code.
import type { AddonInfo } from '../contracts';
import { PREF, type SettingsBackend } from '../screens/settings/prefs';

/** Entries of another shape are left out. */
export function savedAddons(settings: Pick<SettingsBackend, 'get'>): readonly AddonInfo[] {
  const list = settings.get<unknown>(PREF.addons);
  return !Array.isArray(list) ? [] : (list as (Partial<AddonInfo> | null)[]).filter((a): a is AddonInfo => !!a
    && /^addon_[0-9a-f]{16}$/.test(String(a.id)) && typeof a.name === 'string' && typeof a.host === 'string'
    && typeof a.adult === 'boolean' && typeof a.enabled === 'boolean');
}
