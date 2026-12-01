// Portal rows → contract rows. Portals mix strings and numbers and leave fields out, so everything is optional here.
import { RowFlag, isSeparatorName, parseUrl } from '@monktv/source-core';
import type { Category, EpgProgram, LiveRow, MovieRow, RemoteId, SeriesRow } from '@monktv/source-core';
import { hasIdentity, storeCmd } from './cmd';
import type { StalkerCfg } from './descriptor';
import type { J } from './portal';

export const str = (v: unknown): string | undefined => {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  return s && s !== 'null' ? s : undefined;
};
export const int = (v: unknown): number | undefined => {
  const n = Number(str(v));
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
};
export const flag = (v: unknown): boolean => v === true || v === 'true' || int(v) !== undefined;
/** A number when it is exactly one ("007" stays text), so ids do not collide. */
export const ridOf = (v: unknown): RemoteId | undefined => {
  const s = str(v), n = int(v);
  return n !== undefined && String(n) === s ? n : s;
};

export interface Ctx { cfg: StalkerCfg; endpoint: string }

/** Art is often a path on the portal's origin. One that holds the user's identity is dropped. */
export function art(v: unknown, c: Ctx): string | undefined {
  const s = str(v);
  if (!s || s === '0' || hasIdentity(s, c.cfg)) return undefined;
  if (/^https?:\/\//i.test(s)) return s;
  return s.charAt(0) === '/' && s.charAt(1) !== '/' ? parseUrl(c.endpoint)!.origin + s : undefined;
}

export interface PageOf { items: J[]; total: number | undefined; size: number | undefined }
/** `{ data: […], total_items, max_page_items }` or a bare array. */
export function pageOf(js: unknown): PageOf {
  const o = js && typeof js === 'object' && !Array.isArray(js) ? js as J : {};
  const list = Array.isArray(js) ? js : Array.isArray(o.data) ? o.data : [];
  return { items: list.filter((x): x is J => !!x && typeof x === 'object'), total: int(o.total_items), size: int(o.max_page_items) };
}

/** Categories without the portal's own "all" (`*`). */
export function categoriesOf(js: unknown): { cats: Category[]; listed: boolean } {
  const { items } = pageOf(js);
  const cats: Category[] = [];
  for (const o of items) {
    const rid = str(o.id);
    if (!rid || rid === '*' || cats.some((c) => c.rid === rid)) continue;
    cats.push({ rid, name: str(o.title) || str(o.name) || rid, order: cats.length, ...(flag(o.censored) ? { adult: true } : {}) });
  }
  return { cats, listed: items.length > 0 };
}

const year = (v: unknown): number | undefined => {
  const n = Number((/\d{4}/.exec(str(v) || '') || [])[0]);
  return n >= 1870 && n <= 2100 ? n : undefined;
};
const rating10 = (o: J): number | undefined => {
  const n = Number(str(o.rating_imdb) || str(o.rating));
  return n > 0 && n <= 10 ? Math.round(n * 10) : undefined;
};
const put = (o: object, k: string, v: unknown): void => { if (v !== undefined) (o as J)[k] = v; };

export function liveRow(o: J, cats: readonly number[], c: Ctx): LiveRow | undefined {
  const rid = ridOf(o.id);
  if (rid === undefined) return undefined;
  const name = str(o.name) || str(o.title) || String(rid);
  const row: LiveRow = { rid, name, cats: cats.slice() };
  let flags = flag(o.censored) ? RowFlag.adult : 0;
  if (isSeparatorName(name)) flags |= RowFlag.separator;
  if (flag(o.enable_tv_archive) || flag(o.tv_archive) || flag(o.archive)) {
    flags |= RowFlag.archive;
    // Ministra counts hours; a value under 24 is days (OwnTV StalkerClient.archiveDays).
    const n = int(o.tv_archive_duration);
    if (n) row.archiveDays = n < 24 ? n : Math.floor(n / 24);
  }
  put(row, 'num', int(o.number));
  put(row, 'logo', art(o.logo, c));
  // The app asks for the short EPG only of channels with a guide id.
  row.epgId = str(o.xmltv_id) || `stalker-${rid}`;
  const tmp = [o.use_http_tmp_link, o.wowza_tmp_link, o.flussonic_tmp_link, o.nginx_secure_link].some(flag);
  const cmd = storeCmd(o.cmd, tmp, c.cfg, c.endpoint);
  if (cmd) row.loc = { k: 'url', url: cmd };
  if (flags) row.flags = flags;
  return row;
}

export function movieRow(o: J, cats: readonly number[], c: Ctx): MovieRow | undefined {
  const rid = ridOf(o.id);
  if (rid === undefined) return undefined;
  const row: MovieRow = { rid, name: str(o.name) || str(o.o_name) || String(rid), cats: cats.slice() };
  put(row, 'poster', art(o.screenshot_uri || o.poster || o.cover, c));
  put(row, 'year', year(o.year));
  put(row, 'rating10', rating10(o));
  put(row, 'tmdb', int(o.tmdb_id));
  const cmd = storeCmd(o.cmd, false, c.cfg, c.endpoint);
  if (cmd) row.loc = { k: 'url', url: cmd };
  if (flag(o.censored)) row.flags = RowFlag.adult;
  return row;
}

/** A show of the film catalogue (`is_series` on a vod row) has the rid `v:<id>`: its seasons are asked with type=vod. */
export function seriesRow(o: J, cats: readonly number[], c: Ctx, vod: boolean): SeriesRow | undefined {
  const id = ridOf(o.id);
  if (id === undefined) return undefined;
  const row: SeriesRow = { rid: vod ? `v:${id}` : id, name: str(o.name) || str(o.o_name) || String(id), cats: cats.slice() };
  put(row, 'cover', art(o.screenshot_uri || o.poster || o.cover, c));
  put(row, 'year', year(o.year));
  put(row, 'rating10', rating10(o));
  put(row, 'tmdb', int(o.tmdb_id));
  if (flag(o.censored)) row.flags = RowFlag.adult;
  return row;
}

/** Only rows with epoch times: the wall-clock fields have no reliable zone. */
export function programmesOf(js: unknown, ch: string): EpgProgram[] {
  const out: EpgProgram[] = [];
  for (const o of pageOf(js).items) {
    const start = int(o.start_timestamp), stop = int(o.stop_timestamp), title = str(o.name);
    if (!start || !stop || stop <= start || !title) continue;
    const p: EpgProgram = { ch: ch.trim().toLowerCase(), start, stop, title };
    put(p, 'desc', str(o.descr));
    out.push(p);
  }
  return out;
}

const EXPIRY = ['end_date', 'exp_date', 'expire_date', 'expire_billing_date', 'tariff_expired_date', 'phone'];
/** Epoch seconds of the first field with an ISO date (or an epoch, not in `phone`); other formats are ambiguous. */
export function expiryOf(...answers: readonly unknown[]): number | undefined {
  for (const a of answers) {
    const o = a && typeof a === 'object' ? a as J : {};
    for (const k of EXPIRY) {
      const s = str(o[k]) || '';
      if (k !== 'phone' && /^1\d{9}$/.test(s)) return Number(s);
      const m = /^(20\d\d-\d\d-\d\d)(?:[ T](\d\d:\d\d:\d\d))?$/.exec(s);
      const t = m ? Date.parse(`${m[1]}T${m[2] || '00:00:00'}Z`) : NaN;
      if (t > 0) return t / 1000;
    }
  }
  return undefined;
}
