// The portal session, shared by the sync client and the resolver (same JS thread on native), in memory only.
// - Every request uses redirect 'manual'. Only same-origin hops are followed, through the router, a few at most. Another
//   origin (host, port or scheme) gets nothing: the error names it, without path or query, for the user to enter.
// - The router gives the pace: its lanes, spacing, cooldowns and the account meter. There is no queue here: a background
//   request waits in the router while a stream plays, and a play behind it in a queue of ours would never start.
//   For the same reason a sign-in always takes the foreground lane.
// - Concurrent callers share one sign-in. A dead token is renewed at most once per call and once per minute.
// - No error or log line contains a URL, a header, portal text, a token or an identity value.
import { HttpError, isHttpError, parseUrl } from '@monktv/source-core';
import type { AbortSignalLike, HttpResult, HttpRouter } from '@monktv/source-core';
import type { StalkerCfg } from './descriptor';

export type J = Record<string, unknown>;
export type StalkerErrorCode =
  | 'STALKER_MOVED' | 'STALKER_REDIRECTS' | 'STALKER_NOT_PORTAL' | 'STALKER_AUTH_REJECTED' | 'STALKER_LOGIN_REQUIRED'
  | 'STALKER_ACCOUNT_BLOCKED' | 'STALKER_DEVICE_REJECTED' | 'STALKER_SESSION_REFUSED' | 'STALKER_NO_DATA'
  | 'STALKER_EMPTY' | 'STALKER_MALFORMED' | 'STALKER_UNSUPPORTED' | 'STALKER_NOTHING_TO_PLAY' | 'STALKER_LINK_FAULT'
  | 'STALKER_LINK_REFUSED' | 'STALKER_NO_LINK' | 'STALKER_BAD_LINK' | 'STALKER_LINK_OTHER_ORIGIN' | 'STALKER_NO_ARCHIVE';

/** A typed failure with a fixed text. `origin` (scheme://host[:port]) only for STALKER_MOVED and STALKER_LINK_OTHER_ORIGIN. */
export class StalkerError extends Error {
  readonly code: StalkerErrorCode;
  readonly origin?: string;
  /** What discovery had found when the account was refused: the source can still be saved. */
  found?: Pick<StalkerCfg, 'endpoint' | 'macInQuery'>;
  constructor(code: StalkerErrorCode, message: string, origin?: string) {
    super(`stalker: ${message}`);
    this.name = 'StalkerError';
    this.code = code;
    if (origin !== undefined) this.origin = origin;
  }
}
export const isStalkerError = (e: unknown, code?: StalkerErrorCode): e is StalkerError =>
  !!e && (e as { name?: unknown }).name === 'StalkerError' && (!code || (e as StalkerError).code === code);

/** The documented client headers (R-stalker §1.2: Kodi and ARVIO). Both can be replaced per source. */
export const USER_AGENT = 'Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3';
export const X_USER_AGENT = 'Model: MAG250; Link: WiFi';

export const PROBE_REQUESTS = 9;
/** Kept for get_profile, do_auth and the second get_profile: discovery gets the other 6. */
const AFTER_DISCOVERY = 3;
const MAX_HOPS = 2;
export const FG_TIMEOUT_MS = 15_000;
const ANSWER_MAX_BYTES = 4 * 1024 * 1024;
const TTL_MS = { min: 60_000, usual: 300_000, max: 900_000 };
/** At most one renewal, and one new attempt after a refusal, in this time (two boxes on one MAC would end each other's token). */
const RETRY_MS = 60_000;

const enc = encodeURIComponent;
const HOST = /^([a-z0-9._-]+|\[[0-9a-f:.]+\])$/;

// ── Origins and redirects ───────────────────────────────────────────────────

/** scheme|host|port of a plain http(s) URL. Anything that fetch might read in another way has none. */
function originKey(url: string): string | undefined {
  if (/[\\\s\u0000-\u001f]/.test(url)) return undefined;
  const u = parseUrl(url);
  if (!u || !/^https?$/.test(u.scheme) || u.userinfo !== undefined || !HOST.test(u.host)) return undefined;
  return `${u.scheme}|${u.host}|${u.port ? Number(u.port) : u.scheme === 'https' ? 443 : 80}`;
}
export function sameOrigin(a: string, b: string): boolean {
  const k = originKey(a);
  return k !== undefined && k === originKey(b);
}

/** The absolute URL of a Location header, or undefined when it is not a plain http(s) one. */
export function resolveLocation(location: string, from: string): string | undefined {
  const loc = location.trim().replace(/#.*$/, '');
  const f = parseUrl(from);
  if (!f || !loc) return undefined;
  const dir = f.path.slice(0, f.path.lastIndexOf('/') + 1) || '/';
  const url = /^[a-z][a-z0-9+.-]*:/i.test(loc) ? loc
    : loc.slice(0, 2) === '//' ? `${f.scheme}:${loc}`
      : loc.charAt(0) === '/' ? f.origin + loc
        : loc.charAt(0) === '?' ? f.origin + f.path + loc : f.origin + dir + loc;
  return originKey(url) ? url : undefined;
}

function moved(target: string | undefined): StalkerError {
  const u = target && originKey(target) ? parseUrl(target) : null;
  return new StalkerError('STALKER_MOVED', u ? `the portal redirects to ${u.origin}` : 'the portal redirects to another address', u ? u.origin : undefined);
}

/** Requests left; `keep` of them are not for discovery. */
interface Budget { left: number; keep: number }
interface Net { http: HttpRouter; signal: AbortSignalLike }
interface SendOptions { lane: 'foreground' | 'background'; timeoutMs: number; as?: 'text' | 'bytes'; maxBytes?: number; hops: number; budget?: Budget }

/** One GET and its same-origin hops. Returns where the answer came from, too. */
async function send(net: Net, first: string, headers: Record<string, string>, o: SendOptions): Promise<{ r: HttpResult; url: string }> {
  let url = first;
  for (let hop = 0; ; hop++) {
    if (o.budget) {
      if (o.budget.left <= o.budget.keep) throw new StalkerError('STALKER_NOT_PORTAL', 'no portal answered within the request limit');
      o.budget.left--;
    }
    const r = await net.http.for(url).get(url, {
      as: o.as ?? 'text', lane: o.lane, signal: net.signal, timeoutMs: o.timeoutMs, maxBytes: o.maxBytes ?? ANSWER_MAX_BYTES, headers, redirect: 'manual',
    });
    // Only a transport that ignores 'manual' gets here: its answer is not used.
    if (!sameOrigin(r.finalUrl, url)) {
      if (r.body) void r.body.cancel();
      throw moved(r.finalUrl);
    }
    const location = r.status >= 300 && r.status < 400 ? r.headers('location') : null;
    if (!location) return { r, url };
    const next = resolveLocation(location, url);
    if (!next || !sameOrigin(next, url)) throw moved(next);
    if (hop >= o.hops) throw new StalkerError('STALKER_REDIRECTS', 'the portal redirects too often');
    // The origin stays as typed (`:80` or nothing): the router's lanes and cooldown go by it.
    url = parseUrl(url)!.origin + next.slice(parseUrl(next)!.origin.length);
  }
}

/** A status that stops the caller. 401, 403, 429 and 503 also began the router's cooldown for the host. */
function checkStatus(r: HttpResult): void {
  if (r.status >= 200 && r.status < 300) return;
  if (r.body) void r.body.cancel();
  if (r.retryAt !== undefined) throw new HttpError('cooldown', `the portal answered HTTP ${r.status}`, { status: r.status, retryAt: r.retryAt });
  throw new HttpError('network', `HTTP ${r.status}`, { status: r.status });
}

// ── Answers ─────────────────────────────────────────────────────────────────

const DEAD_TOKEN = /^(authorization failed|not_valid_token|(invalid|empty) token)/i;
type Answer = { k: 'js'; js: unknown } | { k: 'refused' | 'empty' | 'malformed' };

export function answerOf(text: string): Answer {
  const t = text.trim();
  if (!t) return { k: 'empty' };
  if (DEAD_TOKEN.test(t)) return { k: 'refused' };
  let v: unknown;
  try { v = JSON.parse(t); } catch (_e) { return { k: 'malformed' }; }
  if (!v || typeof v !== 'object' || !('js' in v)) return { k: 'malformed' };
  const js = (v as J).js;
  const why = js && typeof js === 'object' ? (js as J).error : js;
  return typeof why === 'string' && DEAD_TOKEN.test(why.trim()) ? { k: 'refused' } : { k: 'js', js };
}
const notAnswer = (k: 'empty' | 'malformed'): StalkerError => (k === 'empty'
  ? new StalkerError('STALKER_EMPTY', 'the portal answered with an empty body')
  : new StalkerError('STALKER_MALFORMED', 'the portal did not answer with portal data'));
const rejected = (): StalkerError => new StalkerError('STALKER_AUTH_REJECTED', 'the portal refused this account');

// ── Sign-in ─────────────────────────────────────────────────────────────────

export interface Session { endpoint: string; macInQuery: boolean; token: string; jar: Map<string, string>; profile: J; until: number }
type Draft = Pick<Session, 'endpoint' | 'macInQuery' | 'token' | 'jar'>;

/** API addresses in StreamVault's order (StalkerUrlFactory.kt:37-69). */
export function candidates(portal: string): string[] {
  const p = portal.replace(/[?#].*$/, '').replace(/\/+$/, '');
  if (/\.php$/i.test(p)) return [p];
  const c = /^(.*)\/c(\/index\.html?)?$/i.exec(p);
  if (c) return [`${c[1]}/server/load.php`, `${c[1]}/portal.php`];
  return [`${p}/server/load.php`, `${p}/stalker_portal/server/load.php`, `${p}/portal.php`, `${p}/stalker_portal/portal.php`];
}

const header = (v: string | undefined, usual: string): string => {
  const s = (v || '').replace(/[^ -~]/g, '').trim();
  return s || usual;
};
export const userAgentOf = (cfg: StalkerCfg): string => header(cfg.userAgent, USER_AGENT);

/** The device's zone: the portal is told it, so its days are this device's days. */
export function timeZone(): string {
  try { return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (_e) { return 'UTC'; }
}

function headersOf(cfg: StalkerCfg, s: Pick<Draft, 'endpoint' | 'jar'> & { token?: string }): Record<string, string> {
  const cookies = [`mac=${enc(cfg.mac || '')}`, 'stb_lang=en', `timezone=${enc(timeZone())}`];
  s.jar.forEach((v, k) => cookies.push(`${k}=${v}`));
  const h: Record<string, string> = {
    'User-Agent': userAgentOf(cfg), 'X-User-Agent': header(cfg.xUserAgent, X_USER_AGENT), Accept: '*/*',
    Referer: `${s.endpoint.replace(/(\/server)?\/[^/]*\.php$/i, '')}/c/`, Cookie: cookies.join('; '),
  };
  if (s.token) h.Authorization = `Bearer ${s.token}`;
  return h;
}

/** The transport keeps no cookies (`credentials: 'omit'`): the portal's own ones live with the session. */
function keepCookies(jar: Map<string, string>, r: HttpResult): void {
  const raw = r.headers('set-cookie');
  if (!raw) return;
  // Several headers arrive as one, joined by commas; a comma inside a date is not followed by `name=`.
  for (const c of raw.split(/,(?=\s*[\w.-]+=)/)) {
    const m = /^\s*([\w.-]{1,64})=([\x21-\x3a\x3c-\x7e]{0,1024})\s*(?:;|$)/.exec(c);
    if (!m || /^(mac|stb_lang|timezone)$/i.test(m[1]!)) continue; // never the user's identity
    if (!m[2] || /;\s*max-age=(0|-)/i.test(c)) jar.delete(m[1]!);
    else if (jar.has(m[1]!) || jar.size < 20) jar.set(m[1]!, m[2]);
  }
}

const MAC_QUERY = /^(handshake|get_profile|do_auth|create_link)$/;
export type Params = Readonly<Record<string, string | number>> & { type: string; action: string };

async function request(net: Net, cfg: StalkerCfg, s: Omit<Draft, 'token'> & { token?: string }, params: Params, o: SendOptions): Promise<{ r: HttpResult; url: string }> {
  let q = Object.keys(params).map((k) => `${k}=${enc(String(params[k]))}`).join('&');
  if (s.macInQuery && MAC_QUERY.test(params.action)) q += `&mac=${enc(cfg.mac || '')}`;
  const out = await send(net, `${s.endpoint}?${q}&JsHttpRequest=1-xml`, headersOf(cfg, s), o);
  keepCookies(s.jar, out.r);
  return out;
}

/** The handshake at one address; undefined when no portal answers there. */
async function handshake(net: Net, cfg: StalkerCfg, endpoint: string, macInQuery: boolean, budget: Budget): Promise<Draft | undefined> {
  const s = { endpoint, macInQuery, jar: new Map<string, string>() };
  const { r, url } = await request(net, cfg, s, { type: 'stb', action: 'handshake', token: '' }, { lane: 'foreground', timeoutMs: FG_TIMEOUT_MS, hops: MAX_HOPS, budget });
  if (r.status === 401 || r.status === 403) throw rejected();
  if (r.retryAt !== undefined) checkStatus(r);
  if (r.status < 200 || r.status >= 300) return undefined;
  const a = answerOf(r.text || '');
  if (a.k === 'refused') throw rejected();
  // A few portals answer nothing until `mac=` is in the query as well (StreamVault). Learned here, so that later calls,
  // create_link above all, are sent once.
  if (a.k === 'empty' && !macInQuery) return handshake(net, cfg, endpoint, true, budget);
  const token = a.k === 'js' && a.js && typeof a.js === 'object' ? (a.js as J).token : undefined;
  if (typeof token !== 'string' || !/^[\x21-\x7e]{1,1024}$/.test(token)) return undefined;
  return Object.assign(s, { endpoint: url.replace(/\?.*$/, ''), token }); // where it landed: later calls need no hop
}

async function discover(net: Net, cfg: StalkerCfg, budget: Budget): Promise<Draft> {
  const portal = cfg.portal.replace(/\/+$/, '');
  if (!cfg.mac) throw rejected();
  if (!originKey(portal)) throw new StalkerError('STALKER_NOT_PORTAL', 'the portal address is not a plain http(s) one');
  let away: StalkerError | undefined;
  const tryAll = async (list: readonly string[]): Promise<Draft | undefined> => {
    for (const endpoint of list) {
      if (budget.left <= budget.keep) return undefined;
      try {
        const s = await handshake(net, cfg, endpoint, !!cfg.macInQuery, budget);
        if (s) return s;
      } catch (e) {
        if (isStalkerError(e, 'STALKER_MOVED')) away = away || e;
        // Not a portal here. A network error, a refusal or a cooldown ends the search.
        else if (!isStalkerError(e, 'STALKER_REDIRECTS') && !isStalkerError(e, 'STALKER_NOT_PORTAL') && !(isHttpError(e) && e.kind === 'too-large')) throw e;
      }
    }
    return undefined;
  };
  const saved = cfg.endpoint && sameOrigin(cfg.endpoint, portal) ? cfg.endpoint : undefined;
  const list = saved ? [saved] : candidates(portal);
  let s = await tryAll(list);
  if (!s && list.length > 2 && budget.left > budget.keep) {
    // Only a bare address: where `/` redirects to names the install path. Without any identity, and after the rest,
    // because a 403 here would begin the cooldown.
    budget.left--;
    const r = await net.http.for(portal).get(`${portal}/`, {
      as: 'text', lane: 'foreground', signal: net.signal, timeoutMs: FG_TIMEOUT_MS, maxBytes: ANSWER_MAX_BYTES, redirect: 'manual',
    }).catch((e: unknown) => { if (net.signal.aborted) throw e; return undefined; }); // only a hint
    const location = r && r.status >= 300 && r.status < 400 ? r.headers('location') : null;
    const target = location ? resolveLocation(location, `${portal}/`) : undefined;
    if (location && (!target || !sameOrigin(target, portal))) away = away || moved(target);
    else if (target && /\/c(\/(index\.html?)?)?(\?.*)?$/i.test(target)) s = await tryAll(candidates(target).filter((c) => list.indexOf(c) < 0));
  }
  if (!s) throw away || new StalkerError('STALKER_NOT_PORTAL', 'no portal was found at this address');
  return s;
}

const flat = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
/** R-stalker §1.3: status 0 is fine, 2 asks for the login, anything else is a block. A refused device has no profile id. */
function verdict(p: J): 'ok' | 'login' {
  const why = `${flat(p.msg)} ${flat(p.block_msg)}`.trim(), status = flat(p.status);
  const zero = !status || status === '0';
  if (zero && flat(p.id)) return 'ok';
  if (/conflict|mismatch/i.test(why)) throw new StalkerError('STALKER_DEVICE_REJECTED', 'the portal has another device for this account');
  if (status === '2') return 'login';
  if (!zero || why) throw new StalkerError('STALKER_ACCOUNT_BLOCKED', 'the portal has blocked this account');
  return 'ok';
}

/** Discovery (or the saved address) → handshake → get_profile → with a login: do_auth → get_profile again. */
export async function signIn(net: Net, cfg: StalkerCfg, budget: Budget = { left: PROBE_REQUESTS, keep: AFTER_DISCOVERY }): Promise<Session> {
  const s = await discover(net, cfg, budget);
  budget.keep = 0;
  const ask = async (params: Params): Promise<unknown> => {
    const { r } = await request(net, cfg, s, params, { lane: 'foreground', timeoutMs: FG_TIMEOUT_MS, hops: MAX_HOPS, budget });
    checkStatus(r);
    const a = answerOf(r.text || '');
    if (a.k === 'refused') throw rejected();
    if (a.k !== 'js') throw notAnswer(a.k);
    return a.js;
  };
  const profile = async (second: 0 | 1): Promise<J> => {
    const p: Record<string, string | number> = { hd: 1, auth_second_step: second };
    // Only what the user typed. stb_type, metrics, hashes and the other device values are never made up.
    for (const [k, v] of [['sn', cfg.sn], ['device_id', cfg.deviceId], ['device_id2', cfg.deviceId2], ['signature', cfg.signature]] as const) if (v) p[k] = v;
    const js = await ask({ type: 'stb', action: 'get_profile', ...p });
    if (!js || typeof js !== 'object' || Array.isArray(js)) throw rejected();
    return js as J;
  };
  try {
    let p = await profile(0);
    const first = verdict(p);
    if (cfg.login) {
      const js = await ask({ type: 'stb', action: 'do_auth', login: cfg.login, password: cfg.password || '', device_id: cfg.deviceId || '', device_id2: cfg.deviceId2 || '' });
      if (!js) throw rejected();
      p = await profile(1);
      if (verdict(p) === 'login') throw rejected();
    } else if (first === 'login') {
      throw new StalkerError('STALKER_LOGIN_REQUIRED', 'the portal asks for a login and password');
    }
    const sec = Number(flat(p.watchdog_timeout));
    const ttl = sec > 0 ? Math.min(TTL_MS.max, Math.max(TTL_MS.min, sec * 1000)) : TTL_MS.usual;
    return Object.assign(s, { profile: p, until: Date.now() + ttl });
  } catch (e) {
    if (isStalkerError(e)) e.found = { endpoint: s.endpoint, ...(s.macInQuery ? { macInQuery: true } : {}) };
    throw e;
  }
}

// ── The shared session ──────────────────────────────────────────────────────

export interface CallOptions {
  lane?: 'foreground' | 'background'; timeoutMs?: number;
  /** create_link: exactly one request, with no hop and no second try. */
  once?: boolean;
  /** False: a best-effort call, which never renews the session. */
  renew?: boolean;
}

export interface Portal {
  readonly cfg: StalkerCfg;
  /** The current session, or a new one shared by everyone who asks meanwhile. */
  session(net: Net): Promise<Session>;
  /** The `js` of one API call. */
  call(net: Net, params: Params, o?: CallOptions): Promise<unknown>;
  /** One request with the given session; the caller reads the body. */
  raw(net: Net, s: Session, params: Params, o: { timeoutMs: number; maxBytes: number }): Promise<HttpResult>;
  adopt(s: Session): void;
  /** Forgets the current session (only if it is `s`, when given): the next use signs in again. */
  drop(s?: Session): void;
}

const aborted = (): HttpError => new HttpError('aborted', 'request aborted');

export function createPortal(cfg: StalkerCfg): Portal {
  let cur: Session | undefined;
  let known: Pick<StalkerCfg, 'endpoint' | 'macInQuery'> = { endpoint: cfg.endpoint, macInQuery: cfg.macInQuery };
  let job: { p: Promise<Session>; ac: AbortController; waiting: number } | undefined;
  let failed: { e: StalkerError; until: number } | undefined;
  let renewedAt: number | undefined;

  const adopt = (s: Session): void => { cur = s; failed = undefined; known = { endpoint: s.endpoint, macInQuery: s.macInQuery }; };
  const drop = (s?: Session): void => { if (!s || cur === s) cur = undefined; };
  /** A refusal is an answer: asking again at once would not change it. */
  const refuse = (e: StalkerError): StalkerError => { failed = { e, until: Date.now() + RETRY_MS }; return e; };

  function session(net: Net): Promise<Session> {
    if (net.signal.aborted) return Promise.reject(aborted());
    if (cur && Date.now() < cur.until) return Promise.resolve(cur);
    if (failed && Date.now() < failed.until) return Promise.reject(failed.e);
    if (!job) {
      const ac = new AbortController();
      const j = { ac, waiting: 0, p: signIn({ http: net.http, signal: ac.signal as AbortSignalLike }, Object.assign({}, cfg, known)) };
      job = j;
      j.p.then((s) => { if (job === j) { job = undefined; adopt(s); } },
        (e) => { if (job === j) { job = undefined; if (isStalkerError(e)) refuse(e); } });
    }
    const j = job;
    j.waiting++;
    return new Promise<Session>((resolve, reject) => {
      const onAbort = (): void => {
        reject(aborted());
        // One caller's abort never ends the sign-in of the others.
        if (--j.waiting === 0) { if (job === j) job = undefined; j.ac.abort(); }
      };
      net.signal.addEventListener('abort', onAbort, { once: true });
      const done = (): void => net.signal.removeEventListener('abort', onAbort);
      j.p.then((s) => { done(); resolve(s); }, (e) => { done(); reject(e); });
    });
  }

  return {
    cfg, session, adopt, drop,
    async raw(net, s, params, o) {
      const { r } = await request(net, cfg, s, params, { lane: 'background', as: 'bytes', hops: MAX_HOPS, timeoutMs: o.timeoutMs, maxBytes: o.maxBytes });
      if (r.status === 401 || r.status === 403) drop(s);
      checkStatus(r);
      return r;
    },
    async call(net, params, o = {}) {
      let s = await session(net);
      for (let again = false; ; again = true) {
        const { r } = await request(net, cfg, s, params, { lane: o.lane ?? 'foreground', timeoutMs: o.timeoutMs ?? FG_TIMEOUT_MS, hops: o.once ? 0 : MAX_HOPS });
        if (r.status === 401 || r.status === 403) drop(s);
        checkStatus(r);
        const a = answerOf(r.text || '');
        if (a.k === 'empty' || a.k === 'malformed') throw notAnswer(a.k);
        // `false`, `null` and '' are what a dead token gets. With a new token they mean that there is nothing here.
        if (a.k === 'js' && a.js) return a.js;
        const none = a.k === 'js';
        const e = none ? new StalkerError('STALKER_NO_DATA', 'the portal has no data for this request')
          : new StalkerError('STALKER_SESSION_REFUSED', 'the portal refused the session');
        if (o.renew === false) throw e;
        if (o.once) { drop(s); throw e; } // the next attempt signs in again
        if (again) throw none ? e : refuse(e);
        // The first caller with the dead token renews it; the others find the new session or its sign-in.
        if (cur === s) {
          if (renewedAt !== undefined && Date.now() - renewedAt < RETRY_MS) throw none ? e : refuse(e);
          renewedAt = Date.now();
          cur = undefined;
        }
        s = await session(net);
      }
    },
  };
}

/** Portals in use, by everything that identifies the account. In memory only; the key never leaves this map. */
const portals = new Map<string, { portal: Portal; holders: number }>();
const MAX_PORTALS = 8;
const keyOf = (c: StalkerCfg): string => JSON.stringify(
  [c.portal, c.mac, c.login, c.password, c.sn, c.deviceId, c.deviceId2, c.signature, c.userAgent, c.xUserAgent].map((v) => v || ''));

function entryOf(cfg: StalkerCfg): { portal: Portal; holders: number } {
  const key = keyOf(cfg);
  let e = portals.get(key);
  if (!e) {
    e = { portal: createPortal(cfg), holders: 0 };
    portals.forEach((v, k) => { if (portals.size >= MAX_PORTALS && !v.holders) portals.delete(k); });
    portals.set(key, e);
  }
  return e;
}
/** The portal of this account, for one use (a play, or the sign-in that the probe hands over). */
export const portalOf = (cfg: StalkerCfg): Portal => entryOf(cfg).portal;
/** The same for a sync session. After the last release, the session and its token are forgotten. */
export function holdPortal(cfg: StalkerCfg): { portal: Portal; release(): void } {
  const e = entryOf(cfg);
  let held = true;
  e.holders++;
  return { portal: e.portal, release() { if (held) { held = false; if (--e.holders === 0 && portals.get(keyOf(cfg)) === e) portals.delete(keyOf(cfg)); } } };
}
