// The add-ons the Stremio community lists (its public catalog of them): what the add form offers to pick from. One
// request, kept for the session (once it answered); adult ones are left out, each add-on once.
import { getJson } from '../core/http';
import { obj, type J } from '../core/util';
import type { CommunityAddon } from '../types';

/** Where it is asked (tests point it at the add-on mock). */
export const communityServer = { url: 'https://v3-cinemeta.strem.io/addon_catalog/all/community.json' };

const MAX = 500;
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const webLink = (v: unknown): string | undefined => {
  const s = text(v);
  return s && /^https?:\/\//i.test(s) ? s : undefined;
};

function addonOf(d: J): CommunityAddon | undefined {
  const m = obj(d.manifest);
  const url = webLink(d.transportUrl);
  const name = text(m.name);
  const hints = obj(m.behaviorHints);
  if (!url || !name || !text(m.id) || hints.adult === true) return undefined;
  // Some describe themselves in HTML: its text only.
  const description = text(m.description)
    ?.replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const logo = webLink(m.logo);
  const types = (Array.isArray(m.types) ? m.types : []).filter((t): t is string => typeof t === 'string' && !!t);
  return {
    name: name.slice(0, 80),
    url,
    types: types.slice(0, 6),
    ...(description ? { description: description.slice(0, 300) } : {}),
    ...(logo ? { logo } : {}),
    ...(hints.configurationRequired === true ? { setup: true } : {}),
  };
}

let kept: Promise<CommunityAddon[]> | undefined;

export function communityAddons(signal: AbortSignal): Promise<CommunityAddon[]> {
  if (!kept) {
    const p = getJson(communityServer.url, { signal, timeout: 15_000 }).then((json) => {
      const byId = new Map<string, CommunityAddon>();
      const list = obj(json).addons;
      for (const d of Array.isArray(list) ? list.slice(0, MAX) : []) {
        const id = text(obj(obj(d).manifest).id);
        const a = addonOf(obj(d));
        if (a && id && !byId.has(id)) byId.set(id, a);
      }
      return Array.from(byId.values());
    });
    kept = p;
    p.then(undefined, () => {
      if (kept === p) kept = undefined;
    });
  }
  return kept;
}
