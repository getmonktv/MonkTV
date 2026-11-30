// The manifest (docs/api/responses/manifest.md) and which requests an add-on answers (stremio-core
// src/types/addon/manifest.rs, Manifest::is_resource_supported).
import { count, field, httpUrl, idText, isObject, strings, text } from './read';
import type { Json } from './read';

export interface AddonResource {
  name: string;
  types: readonly string[];
  /** Undefined or empty: every id. */
  idPrefixes?: readonly string[];
}
export interface AddonExtra { name: string; isRequired: boolean; options: readonly string[]; optionsLimit: number }
export interface AddonCatalog { type: string; id: string; name?: string; extra: readonly AddonExtra[] }
export interface AddonManifest {
  id: string; name: string; version: string; description?: string;
  /** http(s) only. The app decides whether to load it: that shows the user's IP address to the logo's host. */
  logo?: string;
  types: readonly string[];
  /** Both forms: a short one has the types and idPrefixes of the manifest, an object only its own. */
  resources: readonly AddonResource[];
  idPrefixes?: readonly string[];
  catalogs: readonly AddonCatalog[];
  /** `adult`: the add-on and everything in it stay behind the parental rule. `configurationRequired`: not usable yet. */
  behaviorHints: { adult: boolean; p2p: boolean; configurable: boolean; configurationRequired: boolean };
}
/** `field` is the first wrong field. */
export type ManifestResult = { ok: true; manifest: AddonManifest } | { ok: false; field: string };

const MAX_LIST = 200;

/** Undefined: no limit. False: there is a limit, but it cannot be read (then nothing may be asked). */
function prefixesOf(o: Json): readonly string[] | undefined | false {
  const v = field(o, 'idPrefixes');
  if (v === undefined) return undefined;
  const list = strings(v, MAX_LIST);
  return !list || (!list.length && (v as unknown[]).length > 0) ? false : list;
}

/** The full form (`extra`), else the old short one (`extraSupported`, `extraRequired`: only supported ones count). */
function extraOf(o: Json): AddonExtra[] {
  const full = field(o, 'extra');
  const out: AddonExtra[] = [];
  const add = (e: AddonExtra): void => { if (!out.some((x) => x.name === e.name)) out.push(e); };
  if (Array.isArray(full)) {
    for (const e of full.slice(0, MAX_LIST)) {
      const name = isObject(e) ? idText(field(e, 'name')) : undefined;
      if (!name) continue;
      // stremio-core always reads `skip` as optional and without options (ExtraPropValid).
      add(name === 'skip' ? { name, isRequired: false, options: [], optionsLimit: 1 } : {
        name, isRequired: field(e, 'isRequired') === true, options: strings(field(e, 'options'), MAX_LIST) ?? [],
        optionsLimit: count(field(e, 'optionsLimit')) ?? 1,
      });
    }
    return out;
  }
  const required = strings(field(o, 'extraRequired'), MAX_LIST) ?? [];
  for (const name of strings(field(o, 'extraSupported'), MAX_LIST) ?? []) {
    add({ name, isRequired: required.indexOf(name) >= 0, options: [], optionsLimit: 1 });
  }
  return out;
}

/** Tolerant: unknown fields are dropped, and so are list entries that cannot be read. */
export function parseManifest(json: unknown): ManifestResult {
  if (!isObject(json)) return { ok: false, field: 'manifest' };
  const id = text(field(json, 'id'), 256), name = text(field(json, 'name'), 200);
  if (!id) return { ok: false, field: 'id' };
  if (!name) return { ok: false, field: 'name' };
  const types = strings(field(json, 'types'), MAX_LIST) ?? [];
  const idPrefixes = prefixesOf(json);
  if (idPrefixes === false) return { ok: false, field: 'idPrefixes' };

  const list = field(json, 'resources');
  if (!Array.isArray(list)) return { ok: false, field: 'resources' };
  const resources: AddonResource[] = [];
  for (const r of list.slice(0, MAX_LIST)) {
    const rname = idText(isObject(r) ? field(r, 'name') : r);
    // stremio-core reads the first resource of a name only.
    if (!rname || resources.some((x) => x.name === rname)) continue;
    const own = isObject(r) ? prefixesOf(r) : idPrefixes;
    // An object without types, or with idPrefixes that cannot be read, matches nothing.
    const out: AddonResource = { name: rname, types: own === false ? [] : isObject(r) ? strings(field(r, 'types'), MAX_LIST) ?? [] : types };
    if (own) out.idPrefixes = own;
    resources.push(out);
  }

  const catalogs: AddonCatalog[] = [];
  const cats = field(json, 'catalogs');
  for (const c of Array.isArray(cats) ? cats.slice(0, MAX_LIST) : []) {
    if (!isObject(c)) continue;
    const type = idText(field(c, 'type')), cid = idText(field(c, 'id')), cname = text(field(c, 'name'), 200);
    if (!type || !cid || catalogs.some((x) => x.type === type && x.id === cid)) continue;
    catalogs.push({ type, id: cid, ...(cname ? { name: cname } : {}), extra: extraOf(c) });
  }
  if (!resources.length && !catalogs.length) return { ok: false, field: 'resources' };

  const h = field(json, 'behaviorHints');
  const hint = (k: string): boolean => isObject(h) && field(h, k) === true;
  const description = text(field(json, 'description'), 2000), logo = httpUrl(field(json, 'logo'));
  return {
    ok: true,
    manifest: {
      id, name, version: text(field(json, 'version'), 64) ?? '',
      ...(description ? { description } : {}), ...(logo ? { logo } : {}), ...(idPrefixes ? { idPrefixes } : {}),
      types, resources, catalogs,
      behaviorHints: { adult: hint('adult'), p2p: hint('p2p'), configurable: hint('configurable'), configurationRequired: hint('configurationRequired') },
    },
  };
}

/** Whether the add-on answers this resource for this type and id. Not for catalogues: see `catalogRequest`. */
export function supportsResource(m: AddonManifest, resource: string, type: string, id: string): boolean {
  const r = m.resources.find((x) => x.name === resource);
  if (!r || r.types.indexOf(type) < 0) return false;
  return !r.idPrefixes || !r.idPrefixes.length || r.idPrefixes.some((p) => id.startsWith(p));
}

/** A film, or one episode of a series. */
export type StreamRequest = { imdb?: string; tmdb?: number } & ({ type: 'movie' } | { type: 'series'; season: number; episode: number });

/**
 * The video id to ask this add-on for, or undefined when it does not answer this title. tt… or tt…:season:episode
 * (docs/api/requests/defineStreamHandler.md), else the same with tmdb:…, which the docs do not define: only for an
 * add-on that names a tmdb prefix for its streams.
 */
export function streamId(m: AddonManifest, q: StreamRequest): string | undefined {
  if (m.behaviorHints.configurationRequired) return undefined;
  let episode = '';
  if (q.type === 'series') {
    if (count(q.season) === undefined || count(q.episode) === undefined) return undefined;
    episode = `:${q.season}:${q.episode}`;
  }
  if (q.imdb && /^tt\d{1,15}$/.test(q.imdb)) {
    const id = q.imdb + episode;
    if (supportsResource(m, 'stream', q.type, id)) return id;
  }
  if (q.tmdb && count(q.tmdb)) {
    const id = `tmdb:${q.tmdb}${episode}`;
    const r = m.resources.find((x) => x.name === 'stream');
    if (r && r.types.indexOf(q.type) >= 0 && (r.idPrefixes ?? []).some((p) => p.startsWith('tmdb') && id.startsWith(p))) return id;
  }
  return undefined;
}
