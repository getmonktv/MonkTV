// Test only: the real add-on service over a fake fetch (jsdom's AbortSignal does not fit Node's fetch). Each add-on is
// https://<name>.example.org/S3cretConf/manifest.json. Every request is recorded; any other URL is an error.
import type { FetchLike } from '@tuo/source-core';
import type { AddonInfo, AppServices } from '../contracts';
import { PREF } from '../screens/settings/prefs';
import { createSettingsBackend, type ShellSettings } from '../shell/settings';
import { createAddons } from './index';

export interface FakeAddon { manifest?: object; streams?: object[]; /** The answer to a stream request waits for it. */ hold?: Promise<void>; status?: number; asked: string[] }
export interface AddonKit {
  settings: ShellSettings; requests: string[]; prefs: Map<string, string>;
  addons: Record<string, FakeAddon>;
  /** Installs it (the disclosure must be accepted). */
  install(name: string, o?: Partial<FakeAddon>): Promise<AddonInfo>;
}
export const urlOf = (name: string): string => `https://${name}.example.org/S3cretConf/manifest.json`;

export function withAddons(services: AppServices, o: { accepted?: boolean } = {}): AddonKit {
  const prefs = new Map<string, string>(), secrets = new Map<string, string>();
  const settings = createSettingsBackend({ get: (k) => prefs.get(k), set: (k, v) => { prefs.set(k, v); }, del: (k) => { prefs.delete(k); } }, {
    read: async () => ({}), write: async (k, v) => { if (v === undefined) secrets.delete(k); else secrets.set(k, v); },
  });
  const kit: AddonKit = {
    settings, prefs, requests: [], addons: {},
    async install(name, a = {}) {
      kit.addons[name] = { asked: [], ...a };
      const accepted = settings.get(PREF.addonsAccepted);
      void settings.set(PREF.addonsAccepted, true);
      const r = await (await services.addons!.load()).add(urlOf(name), new AbortController().signal);
      if (accepted !== true) void settings.del(PREF.addonsAccepted);
      if (!r.ok) throw new Error(r.error.reason);
      kit.requests.length = 0;
      return r.addon;
    },
  };
  const fetchLike: FetchLike = async (url) => {
    kit.requests.push(url);
    const m = /^https:\/\/([\w-]+)\.example\.org\/S3cretConf\/(.*)$/.exec(url), a = m ? kit.addons[m[1]!] : undefined;
    if (!m || !a) throw new TypeError('unexpected request');
    if (m[2] === 'manifest.json') {
      return new Response(JSON.stringify({ id: `org.example.${m[1]}`, name: `Addon ${m[1]}`, version: '1.0.0', types: ['movie', 'series'], resources: ['stream'], catalogs: [], ...a.manifest })) as never;
    }
    a.asked.push(m[2]!);
    const answer = JSON.stringify({ streams: a.streams ?? [] });
    await a.hold;
    return new Response(answer, { status: a.status ?? 200 }) as never;
  };
  Object.assign(services, { settings });
  if (o.accepted !== false) void settings.set(PREF.addonsAccepted, true);
  services.addons = createAddons({ services: () => services, settings, hydrated: Promise.resolve(), fetch: fetchLike });
  return kit;
}
