// Stalker/Ministra portals: handshake → token → get_profile (→ do_auth), with the MAC and device fields exactly as the
// user entered them. Browsers cannot send the portal's Cookie and User-Agent, so web builds refuse portals. Requests
// follow only same-origin redirects. create_link runs only in stream(), once per play; its link is never kept, and only
// the User-Agent goes with the stream (a redirect could take portal headers elsewhere).
import { StreamError } from '@monktv/player/types';
import type { Stream } from '@monktv/player/types';
import { platform } from '@monktv/platform';
import { get, jsonItems, readAll, statusError } from '../core/http';
import type { Body } from '../core/http';
import { listSource, rowByKey, titleFields } from '../core/library';
import type { EpisodeRow, GuideLinks, LiveRow, MovieRow, Save, SeriesRow } from '../core/library';
import { formatOfExt, isSeparator } from '../core/match';
import type { Meter, Stage } from '../core/progress';
import type { Claim, Probed } from '../core/registry';
import { kvGet, kvSet, memo, memoRecent, secretGet, secretSet, state } from '../core/store';
import type { State } from '../core/store';
import { brand, parseQuery, parseUrl, seal, unseal } from '../core/url';
import { isAbort, pacer, raceAbort } from '../core/util';
import { SourceError } from '../types';
import type { Programme, Source, SourceEntry } from '../types';

/** Only what the user typed, plus where the probe found the API. */
interface Login {
  portal: string;
  mac: string;
  endpoint?: string;
  macInQuery?: boolean;
  login?: string;
  password?: string;
  sn?: string;
  deviceId?: string;
  deviceId2?: string;
  signature?: string;
}
interface Session {
  endpoint: string;
  macInQuery: boolean;
  token: string;
  jar: Map<string, string>;
  until: number;
}
interface Opts {
  signal: AbortSignal;
  scope?: string;
  force?: boolean;
  once?: boolean;
}
type J = Record<string, unknown>;
type Params = Record<string, string | number>;
type Answer = { js: unknown } | 'dead' | 'empty' | 'bad';

const UA =
  'Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3';
const X_UA = 'Model: MAG250; Link: WiFi';
const MAC_QUERY = /^(handshake|get_profile|do_auth|create_link)$/;
const DEAD_RE = /^(authorization failed|not_valid_token|(invalid|empty) token)/i;
const TTL_MS: [number, number, number] = [60_000, 300_000, 900_000]; // min, usual, max
const PAGES = 200;
const SERIES_CACHE_MS = 7 * 86_400_000;
/** Shares of a sync's stages: a portal gives no guide file. */
const PLAN: readonly Stage[] = [
  ['account', false, 2],
  ['live', false, 30],
  ['live', true, 8],
  ['movies', false, 30],
  ['movies', true, 8],
  ['series', false, 16],
  ['series', true, 6],
];
const LOOPBACK = /^(localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1?\])$/i;

const enc = encodeURIComponent;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const str = (v: unknown): string | undefined => {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  return s && s !== 'null' ? s : undefined;
};
const int = (v: unknown): number | undefined => {
  const n = Number(str(v));
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
};
const flag = (v: unknown): boolean => v === true || v === 'true' || int(v) !== undefined;
const rejected = (): SourceError => new SourceError('auth', 'The portal refused this MAC address or login.');
const notPortal = (): SourceError => new SourceError('not-a-source', 'The portal did not answer with portal data.');
const notFound = (): StreamError => new StreamError('not-found', 'The portal does not list this item.');

function timeZone(): string {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch (_e) {
    return 'UTC';
  }
}

/** The MAC as typed or percent-encoded, in any case. */
const macRe = (mac: string): RegExp => new RegExp(mac.split(':').join('(?::|%3A)'), 'gi');

/** Whether `s` holds one of the user's identity values. */
function hasIdentity(s: string, l: Login): boolean {
  if (macRe(l.mac).test(s)) return true;
  let plain = s;
  try {
    plain = decodeURIComponent(s);
  } catch (_e) {
    /* not encoded */
  }
  return [l.login, l.password, l.sn, l.deviceId, l.deviceId2, l.signature].some(
    (v) => !!v && v.length > 2 && (s.indexOf(v) >= 0 || plain.indexOf(v) >= 0),
  );
}

// ── Requests ──

function headersOf(l: Login, s: Pick<Session, 'endpoint' | 'jar' | 'token'>): Record<string, string> {
  const cookies = [`mac=${enc(l.mac)}`, 'stb_lang=en', `timezone=${enc(timeZone())}`];
  s.jar.forEach((v, k) => cookies.push(`${k}=${v}`));
  const h: Record<string, string> = {
    'User-Agent': UA,
    'X-User-Agent': X_UA,
    Accept: '*/*',
    Cookie: cookies.join('; '),
    Referer: `${s.endpoint.replace(/(\/server)?\/[^/]*\.php$/i, '')}/c/`,
  };
  if (s.token) h.Authorization = `Bearer ${s.token}`;
  return h;
}

/** Fetch keeps no cookies: the portal's own (a PHP session) live with the session, never the user's identity ones. */
function keepCookies(jar: Map<string, string>, raw: string | null): void {
  if (!raw) return;
  // Several headers arrive joined by commas; a comma inside a date is not followed by `name=`.
  for (const c of raw.split(/,(?=\s*[\w.-]+=)/)) {
    const m = /^\s*([\w.-]{1,64})=([\x21-\x3a\x3c-\x7e]{0,1024})\s*(?:;|$)/.exec(c);
    if (!m || /^(mac|stb_lang|timezone)$/i.test(m[1]!)) continue;
    if (!m[2] || /;\s*max-age=(0|-)/i.test(c)) jar.delete(m[1]!);
    else if (jar.has(m[1]!) || jar.size < 20) jar.set(m[1]!, m[2]);
  }
}

function answerOf(t: string): Answer {
  if (!t) return 'empty';
  if (DEAD_RE.test(t)) return 'dead';
  let v: unknown;
  try {
    v = JSON.parse(t);
  } catch (_e) {
    return 'bad';
  }
  if (!v || typeof v !== 'object' || !('js' in v)) return 'bad';
  const js = (v as J).js;
  const why = js && typeof js === 'object' ? (js as J).error : js;
  return typeof why === 'string' && DEAD_RE.test(why.trim()) ? 'dead' : { js };
}

/** answerOf for an answer read as it arrives: the rows of its list (`js` or `js.data`) go to `onRow` one by one, so a
 *  list of hundreds of thousands of channels is never one text or one tree. */
async function answerRows(body: Body, onRow: (o: J) => void, signal: AbortSignal): Promise<Answer> {
  let head = '',
    js: unknown,
    error: unknown;
  const items = jsonItems(
    (v, key, depth) => {
      if (depth === 1 && key === 'js') js = v;
      else if (depth === 2 && key === 'error') error = v;
      else if (depth > 1 && key === '' && v && typeof v === 'object' && !Array.isArray(v)) onRow(v as J);
    },
    (key, depth) => {
      if (depth === 1 && key === 'js') js = true;
      return (depth === 1 && key === 'js') || (depth === 2 && key === 'data');
    },
  );
  const dec = new TextDecoder('utf-8');
  const tick = pacer(signal);
  try {
    for (let c = await body.read(); c; c = await body.read()) {
      const t = dec.decode(c, { stream: true });
      if (head.length < 256) head += t.slice(0, 256);
      items.write(t);
      await tick();
    }
    items.write(dec.decode());
    if (!items.end()) return head.trim() ? 'bad' : 'empty';
  } catch (e) {
    body.cancel();
    if (!(e instanceof SyntaxError)) throw e;
    return DEAD_RE.test(head.trim()) ? 'dead' : 'bad';
  }
  if (js === undefined) return 'bad';
  const why = js === true ? error : js;
  return typeof why === 'string' && DEAD_RE.test(why.trim()) ? 'dead' : { js };
}

function absolute(loc: string, from: string): string {
  const f = parseUrl(from)!;
  if (/^[a-z][a-z0-9+.-]*:/i.test(loc)) return loc;
  if (loc.slice(0, 2) === '//') return `${f.scheme}:${loc}`;
  return loc.charAt(0) === '/' ? f.origin + loc : f.origin + f.path.replace(/[^/]*$/, '') + loc;
}

/** One API call. Same-origin redirects are followed twice at most; another origin gets nothing. With `onRow` the
 *  answer's list is streamed to it (answerRows). */
async function send(
  l: Login,
  s: Pick<Session, 'endpoint' | 'macInQuery' | 'jar' | 'token'>,
  params: Params,
  o: Opts,
  onRow?: (o: J) => void,
): Promise<{ a: Answer; at: string }> {
  let q = Object.keys(params)
    .map((k) => `${k}=${enc(String(params[k]))}`)
    .join('&');
  if (s.macInQuery && MAC_QUERY.test(String(params.action))) q += `&mac=${enc(l.mac)}`;
  let at = s.endpoint;
  const origin = parseUrl(at)!.origin;
  for (let hop = 0; ; hop++) {
    const res = await get(`${at}?${q}&JsHttpRequest=1-xml`, {
      signal: o.signal,
      scope: o.scope,
      force: o.force,
      headers: headersOf(l, s),
      redirect: 'manual',
      timeout: 15_000,
    });
    keepCookies(s.jar, res.header('set-cookie'));
    const loc = res.status >= 300 && res.status < 400 ? res.header('location') : null;
    if (loc) {
      const next = parseUrl(absolute(loc.trim(), at));
      if (!next || next.origin !== origin)
        throw new SourceError(
          'not-a-source',
          next ? `The portal moved to ${next.origin}. Add that address instead.` : 'The portal redirects elsewhere.',
        );
      if (hop >= 2 || o.once) throw new SourceError('unreachable', 'The portal redirects too often.');
      at = next.origin + next.path;
      continue;
    }
    if (!res.ok) throw statusError(res.status);
    if (onRow) return { a: await answerRows(res.body, onRow, o.signal), at };
    return { a: answerOf(new TextDecoder('utf-8').decode(await readAll(res.body)).trim()), at };
  }
}

// ── Sign-in ──

/** API addresses to try, the usual install paths first. */
function candidates(portal: string): string[] {
  const p = portal.replace(/[?#].*$/, '').replace(/\/+$/, '');
  if (/\.php$/i.test(p)) return [p];
  const c = /^(.*)\/c(\/index\.html?)?$/i.exec(p);
  if (c) return [`${c[1]}/server/load.php`, `${c[1]}/portal.php`];
  return [
    `${p}/server/load.php`,
    `${p}/stalker_portal/server/load.php`,
    `${p}/portal.php`,
    `${p}/stalker_portal/portal.php`,
  ];
}

async function handshake(l: Login, endpoint: string, macInQuery: boolean, o: Opts): Promise<Session | undefined> {
  const s: Session = { endpoint, macInQuery, jar: new Map(), token: '', until: 0 };
  const { a, at } = await send(l, s, { type: 'stb', action: 'handshake', token: '' }, o);
  if (a === 'dead') throw rejected();
  // A few portals answer nothing until `mac=` is in the query too: learned here, so create_link is sent once.
  if (a === 'empty' && !macInQuery) return handshake(l, endpoint, true, o);
  const token = typeof a === 'object' ? obj(a.js).token : undefined;
  if (typeof token !== 'string' || !/^[\x21-\x7e]{1,1024}$/.test(token)) return undefined;
  s.endpoint = at;
  s.token = token;
  return s;
}

/** Status 0 with a profile id is fine, 2 asks for the login, anything else is a block. */
function verdict(p: J): 'ok' | 'login' {
  const why = `${str(p.msg) || ''} ${str(p.block_msg) || ''}`.trim(),
    status = str(p.status) || '0';
  if (status === '0' && str(p.id)) return 'ok';
  if (/conflict|mismatch/i.test(why))
    throw new SourceError('auth', 'The portal has another device registered for this account.');
  if (status === '2') return 'login';
  if (status !== '0' || why) throw new SourceError('expired', 'The portal has blocked this account.');
  return 'ok';
}

async function signIn(l: Login, o: Opts): Promise<Session> {
  let s: Session | undefined, away: SourceError | undefined;
  for (const ep of l.endpoint ? [l.endpoint] : candidates(l.portal)) {
    try {
      s = await handshake(l, ep, !!l.macInQuery, o);
    } catch (e) {
      // Not a portal at this address: try the next one. A refusal or a dead server ends the search.
      if (!(e instanceof SourceError) || e.reason !== 'not-a-source') throw e;
      if (/moved/.test(e.message)) away = away || e;
    }
    if (s) break;
  }
  if (!s) throw away || new SourceError('not-a-source', 'No Stalker portal answered at this address.');
  const session = s;
  const ask = async (params: Params): Promise<unknown> => {
    const { a } = await send(l, session, params, o);
    if (a === 'dead') throw rejected();
    if (typeof a !== 'object') throw notPortal();
    return a.js;
  };
  const profile = async (second: number): Promise<J> => {
    const p: Params = { type: 'stb', action: 'get_profile', hd: 1, auth_second_step: second };
    if (l.sn) p.sn = l.sn;
    if (l.deviceId) p.device_id = l.deviceId;
    if (l.deviceId2) p.device_id2 = l.deviceId2;
    if (l.signature) p.signature = l.signature;
    const js = await ask(p);
    if (!js || typeof js !== 'object' || Array.isArray(js)) throw rejected();
    return js as J;
  };
  let p = await profile(0);
  const first = verdict(p);
  if (l.login) {
    if (
      !(await ask({
        type: 'stb',
        action: 'do_auth',
        login: l.login,
        password: l.password || '',
        device_id: l.deviceId || '',
        device_id2: l.deviceId2 || '',
      }))
    )
      throw rejected();
    p = await profile(1);
    if (verdict(p) === 'login') throw rejected();
  } else if (first === 'login') {
    throw new SourceError('auth', 'The portal asks for a login and password.');
  }
  const sec = Number(str(p.watchdog_timeout));
  session.until = Date.now() + (sec > 0 ? Math.min(TTL_MS[2], Math.max(TTL_MS[0], sec * 1000)) : TTL_MS[1]);
  return session;
}

/** The session of each source, shared by sync, find and stream; in memory only, gone with the source's state. */
const sessions = new WeakMap<State, { p: Promise<Session>; s?: Session }>();

async function session(id: string, l: Login, signal: AbortSignal): Promise<Session> {
  for (;;) {
    const st = state(id);
    let slot = sessions.get(st);
    if (!slot) {
      const p = signIn(l, { signal, scope: id });
      const mine: { p: Promise<Session>; s?: Session } = { p };
      sessions.set(st, (slot = mine));
      p.then(
        (s) => {
          mine.s = s;
        },
        () => {
          if (sessions.get(st) === mine) sessions.delete(st);
        },
      );
    }
    try {
      const s = await raceAbort(slot.p, signal);
      if (Date.now() < s.until) return s;
      if (sessions.get(st) === slot) sessions.delete(st);
    } catch (e) {
      // Another caller's sign-in was aborted: sign in again for this one.
      if (signal.aborted || !isAbort(e)) throw e;
    }
  }
}

function drop(id: string, s: Session): void {
  const st = state(id),
    slot = sessions.get(st);
  if (slot && slot.s === s) sessions.delete(st);
}

/** The `js` of one call, or undefined when the portal has no data for it. A dead token is renewed once. With `onRow`
 *  the rows of its list are streamed to it instead (send). */
async function call(
  id: string,
  l: Login,
  params: Params,
  signal: AbortSignal,
  onRow?: (o: J) => void,
): Promise<unknown> {
  for (let again = false; ; again = true) {
    const s = await session(id, l, signal);
    const { a } = await send(l, s, params, { signal, scope: id }, onRow);
    if (a === 'empty' || a === 'bad') throw notPortal();
    if (typeof a === 'object' && a.js) return a.js;
    // `false`, null and '' are what a dead token gets too; with a new token they mean "nothing here".
    if (again) {
      if (a === 'dead') throw new SourceError('auth', 'The portal refused the session.');
      return undefined;
    }
    drop(id, s);
  }
}

// ── Rows ──

/** `{ data: [...], total_items, max_page_items }` or a bare array. */
function pageOf(js: unknown): { items: J[]; total?: number; size?: number } {
  const o = obj(js);
  const items = (Array.isArray(js) ? js : Array.isArray(o.data) ? o.data : []).filter(
    (x: unknown): x is J => !!x && typeof x === 'object',
  );
  return { items, total: int(o.total_items), size: int(o.max_page_items) };
}

/** Pages of one list until its end, a page with nothing new (`seen` is shared by the lists of a kind), or the budget. */
async function readList(
  ask: (p: Params) => Promise<unknown>,
  params: Params,
  seen: Set<string>,
  budget: { left: number },
  onRow: (o: J) => void,
  m?: Meter,
): Promise<void> {
  const from = seen.size;
  let got = 0;
  for (let p = 1; budget.left > 0; p++) {
    budget.left--;
    const { items, total, size } = pageOf(await ask(Object.assign({}, params, { p })));
    let fresh = 0;
    got += items.length;
    for (const o of items) {
      const k = str(o.id);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      fresh++;
      onRow(o);
    }
    // Rows read of the total the list says, after those of the lists read before it.
    if (m) m.count(seen.size, total !== undefined ? Math.max(from + total, seen.size) : undefined);
    if (!fresh || (total !== undefined ? got >= total : size === undefined || items.length < size)) return;
  }
}

const splitCmd = (raw: string): [string, string] => {
  let s = raw.trim();
  const m = /^(ffmpeg|ffrt\d*|auto)\s+/i.exec(s);
  if (m) s = s.slice(m[0].length).trim();
  const q = s.charAt(0);
  if ((q === '"' || q === "'") && s.length > 1 && s.charAt(s.length - 1) === q) s = s.slice(1, -1).trim();
  return [m ? m[1]!.toLowerCase() : '', s];
};

/** A loopback host is a portal's placeholder, unless the portal itself is there. */
const placeholder = (url: string, endpoint: string): boolean => {
  const u = parseUrl(url);
  return !!u && LOOPBACK.test(u.host) && u.origin !== parseUrl(endpoint)!.origin;
};

/**
 * What a row keeps of its command: no play_token, the MAC as `{mac}`, credentials sealed into `table` (a portal backed
 * by a panel hands out its login in the URL). `=url` is a link to play as it is (a real host with a query or a file
 * name, and no temporary-link flag: create_link would blank its stream id).
 */
function storeCmd(
  raw: unknown,
  tmp: boolean,
  l: Login,
  endpoint: string,
  table: Map<string, number>,
): string | undefined {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 8192) return undefined;
  const [solution, rest] = splitCmd(raw);
  const u = /^https?:/i.test(rest) && !/\s/.test(rest) ? parseUrl(rest) : null;
  const direct = !!u && !tmp && !placeholder(rest, endpoint) && (!!u.query || u.path.indexOf('.') >= 0);
  let s = rest
    .replace(/([?&])play_token=[^&#\s]*(&)?/gi, (_m, lead: string, next?: string) => (next ? lead : ''))
    .replace(macRe(l.mac), '{mac}');
  if (!s) return undefined;
  if (u) s = seal(s, table);
  return direct ? `=${s}` : solution ? `${solution} ${s}` : s;
}

const extOfCmd = (cmd: string | undefined): string => (/\.([a-z0-9]{2,4})(?:[?#\s]|$)/i.exec(cmd || '') || [])[1] || '';

function art(v: unknown, l: Login, endpoint: string): string | undefined {
  const s = str(v);
  if (!s || s === '0' || hasIdentity(s, l)) return undefined;
  if (/^https?:\/\//i.test(s)) return s;
  return s.charAt(0) === '/' && s.charAt(1) !== '/' ? parseUrl(endpoint)!.origin + s : undefined;
}

/** "280:2" → 2, season_number, "Specials" → 0, "Season 2" → 2. */
function seasonNumber(o: J, i: number): number {
  const n = int(o.season_number) ?? int((/:(\d+)$/.exec(str(o.id) || '') || [])[1]);
  if (n !== undefined) return n;
  const name = str(o.season_name) || str(o.name) || '';
  return /\bspecials?\b/i.test(name) ? 0 : (int((/(\d+)\s*$/.exec(name) || [])[1]) ?? i + 1);
}

/** The http(s) URL of a create_link answer or of a direct row. A link that would take the account to another origin is
 *  refused; no error contains the value. */
function playable(raw: string, l: Login, endpoint: string): string {
  let url = splitCmd(raw)[1];
  const origin = parseUrl(endpoint)!.origin;
  if (/^\/[^/]/.test(url)) url = origin + url;
  const u = /^https?:\/\//i.test(url) && !/[\s"'`<>\\\u0000-\u001f\u007f]/.test(url) ? parseUrl(url) : null;
  if (!u || placeholder(url, endpoint))
    throw new StreamError('refused', 'The portal did not answer with a playable link.');
  if (u.origin !== origin && hasIdentity(url, l))
    throw new StreamError('refused', 'The portal’s link points to another server.');
  return url;
}

// ── Probe and source ──

export async function probe(claim: Claim, signal: AbortSignal): Promise<Probed> {
  if (platform.webSecurity)
    throw new SourceError(
      'app-only',
      'Stalker portals need the Android or iOS app: browsers cannot send the headers portals require.',
    );
  const l = Object.assign({}, claim.data) as unknown as Login;
  const s = await signIn(l, { signal, force: true });
  l.endpoint = s.endpoint;
  if (s.macInQuery) l.macInQuery = true;
  const u = parseUrl(l.portal);
  return {
    name: (u && brand(u.host)) || 'Portal',
    async save(id) {
      await secretSet(id, l);
      // The first sync goes on with this token.
      sessions.set(state(id), { p: Promise.resolve(s), s });
    },
  };
}

export function open(entry: SourceEntry): Source {
  const id = entry.id;
  const login = async (): Promise<Login> => {
    const l = await memo(id, 'login', () => secretGet<Login>(id));
    if (!l) throw new SourceError('auth', 'This portal has no login stored. Add it again.');
    return l;
  };
  /** Credentials taken out of stored commands; a reference is its index. */
  const table = (): Promise<Map<string, number>> =>
    memo(id, 'vals', async () => {
      const t = new Map<string, number>();
      ((await secretGet<string[]>(id, 'vals')) ?? []).forEach((v, i) => t.set(v, i));
      return t;
    });
  const saveTable = (t: Map<string, number>): Promise<void> => secretSet(id, Array.from(t.keys()), 'vals');

  async function lists(signal: AbortSignal, m: Meter, save: Save): Promise<GuideLinks> {
    m.stage('account', false);
    const l = await login();
    const ask = (p: Params): Promise<unknown> => call(id, l, p, signal);
    const endpoint = (await session(id, l, signal)).endpoint;
    const vals = await table();
    m.stage('live', false);
    const genres = new Map<string, string>();
    for (const g of pageOf(await ask({ type: 'itv', action: 'get_genres' })).items) {
      const k = str(g.id);
      if (k && k !== '*') genres.set(k, str(g.title) || str(g.name) || k);
    }
    const live: LiveRow[] = [];
    const addLive = (o: J): void => {
      const cid = str(o.id),
        name = str(o.name) || cid || '';
      if (!cid || isSeparator(name)) return;
      const r: LiveRow = { id: cid, name };
      const n = int(o.number),
        logo = art(o.logo, l, endpoint),
        group = genres.get(str(o.tv_genre_id) || '');
      const tmp = [o.use_http_tmp_link, o.wowza_tmp_link, o.flussonic_tmp_link, o.nginx_secure_link].some(flag);
      const cmd = storeCmd(o.cmd, tmp, l, endpoint, vals);
      if (n) r.number = n;
      if (logo) r.logo = logo;
      if (group) r.group = group;
      if (flag(o.censored)) r.adult = true;
      if (cmd) r.url = cmd;
      live.push(r);
    };
    const seenLive = new Set<string>();
    // Every channel in one answer, read as it arrives; pages only when the portal gives nothing there.
    await call(id, l, { type: 'itv', action: 'get_all_channels' }, signal, (o) => {
      const k = str(o.id);
      if (k && !seenLive.has(k)) {
        seenLive.add(k);
        addLive(o);
        m.count(live.length);
      }
    });
    if (!live.length)
      await readList(
        ask,
        { type: 'itv', action: 'get_ordered_list', genre: '*', fav: 0, force_ch_link_check: 0 },
        seenLive,
        { left: PAGES },
        addLive,
        m,
      );
    seenLive.clear();
    // Rows are stored after the credentials their commands refer to.
    await saveTable(vals);
    await save('live', live);

    /** Rows of one section: all at once ('*'), or category by category when that gives nothing. */
    const section = async (type: string, onRow: (o: J) => void): Promise<void> => {
      const seen = new Set<string>(),
        budget = { left: PAGES };
      const cats = pageOf(await ask({ type, action: 'get_categories' }))
        .items.map((c) => str(c.id))
        .filter((c): c is string => !!c && c !== '*');
      const params = (category: string): Params => ({ type, action: 'get_ordered_list', category, sortby: 'added' });
      await readList(ask, params('*'), seen, budget, onRow, m);
      if (!seen.size)
        for (let i = 0; i < cats.length; i++) {
          m.part(i, cats.length);
          await readList(ask, params(cats[i]!), seen, budget, onRow, m);
        }
    };
    const movies: MovieRow[] = [],
      series: SeriesRow[] = [];
    const show = (o: J, key: string): void => {
      const name = str(o.name) || str(o.o_name) || key;
      series.push(
        Object.assign(
          { key, name },
          titleFields(name, int((/\d{4}/.exec(str(o.year) || '') || [])[0]), int(o.tmdb_id)),
        ),
      );
    };
    m.stage('movies', false);
    await section('vod', (o) => {
      const vid = str(o.id)!;
      // A show filed among the films: its seasons are asked with type=vod.
      if (flag(o.is_series)) return show(o, `v:${vid}`);
      const name = str(o.name) || str(o.o_name) || vid,
        cmd = storeCmd(o.cmd, false, l, endpoint, vals);
      if (!cmd) return;
      movies.push(
        Object.assign(
          { key: `m:${vid}`, name, format: formatOfExt(extOfCmd(cmd)), url: cmd },
          titleFields(name, int((/\d{4}/.exec(str(o.year) || '') || [])[0]), int(o.tmdb_id)),
        ),
      );
    });
    await saveTable(vals);
    await save('movies', movies);
    m.stage('series', false);
    await section('series', (o) => show(o, `s:${str(o.id)}`));
    await save('series', series);
    // Portals' own guide (get_epg_info) is not read yet.
    return { urls: [], from: 'panel', own: false };
  }

  /** Seasons and episodes of a show, named `S1E2`. Episodes keep their command when the portal gives it with the list. */
  function episodes(key: string, signal: AbortSignal): Promise<EpisodeRow[]> {
    return memoRecent(id, `si:${key}`, async () => {
      const cached = await kvGet<{ at: number; eps: EpisodeRow[] }>(id, `si:${key}`);
      if (cached && Date.now() - cached.at < SERIES_CACHE_MS) return cached.eps;
      const l = await login();
      const ask = (p: Params): Promise<unknown> => call(id, l, p, signal);
      const endpoint = (await session(id, l, signal)).endpoint;
      const vals = await table();
      const type = key.charAt(0) === 'v' ? 'vod' : 'series';
      const base: Params = { type, action: 'get_ordered_list', movie_id: key.slice(2) };
      const seasons: J[] = [],
        eps: EpisodeRow[] = [],
        budget = { left: 40 };
      await readList(
        ask,
        type === 'vod' ? Object.assign({ season_id: 0, episode_id: 0 }, base) : base,
        new Set(),
        budget,
        (o) => {
          seasons.push(o);
        },
      );
      for (let i = 0; i < seasons.length; i++) {
        const row = seasons[i]!,
          sid = str(row.id)!,
          n = seasonNumber(row, i);
        const ep = (k: number, epId: string, cmdRaw: unknown): void => {
          const cmd = storeCmd(cmdRaw, false, l, endpoint, vals);
          const e: EpisodeRow = {
            key: `e:${[key, sid, epId].map(enc).join('/')}`,
            name: `S${n}E${k}`,
            format: formatOfExt(extOfCmd(cmd)),
            season: n,
            episode: k,
          };
          if (cmd) e.url = cmd;
          eps.push(e);
        };
        // One command for the season, with the list of its episode numbers; else one more level.
        const numbers = Array.isArray(row.series)
          ? row.series.map(int).filter((x): x is number => x !== undefined)
          : [];
        if (numbers.length && str(row.cmd)) for (const k of numbers) ep(k, `#${k}`, row.cmd);
        else {
          let k = 0;
          await readList(ask, Object.assign({}, base, { season_id: sid }), new Set(), budget, (o) => {
            k++;
            ep(int(o.series_number) ?? int(o.episode_number) ?? k, str(o.id)!, o.cmd);
          });
        }
      }
      await saveTable(vals);
      await kvSet(id, `si:${key}`, { at: Date.now(), eps });
      return eps;
    });
  }

  /** The command and series number of an episode key; the files level is read now when the list had no command. */
  async function episodeCmd(key: string, l: Login, signal: AbortSignal): Promise<{ cmd: string; series: number }> {
    const parts = key
      .slice(2)
      .split('/')
      .map((p) => decodeURIComponent(p));
    if (parts.length !== 3 || !/^[sv]:/.test(parts[0]!)) throw notFound();
    const [show, sid, epId] = parts as [string, string, string];
    const series = epId.charAt(0) === '#' ? Number(epId.slice(1)) : 0;
    const row = (await episodes(show, signal)).filter((e) => e.key === key)[0];
    if (row && row.url) return { cmd: row.url, series };
    const files: J[] = [];
    const params: Params = {
      type: show.charAt(0) === 'v' ? 'vod' : 'series',
      action: 'get_ordered_list',
      movie_id: show.slice(2),
      season_id: sid,
      episode_id: epId,
    };
    await readList(
      (p) => call(id, l, p, signal),
      params,
      new Set(),
      { left: 10 },
      (o) => {
        files.push(o);
      },
    );
    const file =
      files.filter((o) => str(o.id) === epId && str(o.cmd))[0] ||
      files.filter((o) => str(o.cmd) && !flag(o.is_episode) && o.series_number === undefined)[0];
    if (!file) throw notFound();
    return { cmd: storeCmd(file.cmd, false, l, (await session(id, l, signal)).endpoint, await table()) || '', series };
  }

  async function stream(key: string, signal: AbortSignal, catchup?: Programme): Promise<Stream> {
    if (catchup) throw new StreamError('not-found', 'Catch-up is not available for portals.');
    try {
      const l = await login();
      let type = 'vod',
        cmd: string,
        series = 0;
      if (key.slice(0, 2) === 'e:') ({ cmd, series } = await episodeCmd(key, l, signal));
      else {
        const row = await rowByKey(id, key);
        if (!row || !row.url) throw notFound();
        if ('id' in row) type = 'itv';
        cmd = row.url;
      }
      cmd = unseal(cmd, Array.from((await table()).keys()));
      const s = await session(id, l, signal);
      let raw: string;
      if (cmd.charAt(0) === '=') raw = cmd.slice(1).split('{mac}').join(enc(l.mac));
      else {
        // Exactly one request: no redirect, no second try. Its link is used once and never kept.
        const { a } = await send(
          l,
          s,
          {
            type,
            action: 'create_link',
            cmd: cmd.split('{mac}').join(l.mac),
            series,
            forced_storage: type === 'itv' ? 'undefined' : 0,
            disable_ad: 0,
            download: 0,
          },
          { signal, scope: id, once: true },
        );
        const o = typeof a === 'object' ? obj(a.js) : {};
        const error = str(o.error);
        if (a === 'dead' || !str(o.cmd)) drop(id, s);
        if (a === 'dead') throw new StreamError('refused', 'The portal refused the session. Try again.');
        if ((error && error !== '0' && error !== 'false') || !str(o.cmd))
          throw new StreamError('refused', 'The portal refused a link for this item.');
        raw = str(o.cmd)!;
      }
      const url = playable(raw, l, s.endpoint);
      const u = parseUrl(url)!;
      // `…/play/live.php?…&extension=ts`: the path does not always name the format.
      const ext = extOfCmd(u.path) || parseQuery(u.query).extension || '';
      let format = formatOfExt(ext);
      if (format === 'other' && type === 'itv') format = 'ts';
      return { url, format, live: type === 'itv', headers: { 'User-Agent': UA } };
    } catch (e) {
      if (e instanceof SourceError && (e.reason === 'auth' || e.reason === 'expired'))
        throw new StreamError('refused', e.message);
      throw e;
    }
  }

  return listSource(entry, {
    limited: true,
    plan: PLAN,
    lists,
    stream,
    episodes: async (row, signal) =>
      (await episodes(row.key, signal)).map((e) => Object.assign({}, e, { name: `${row.name} ${e.name}` })),
  });
}
