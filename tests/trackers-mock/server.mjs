// Mock of the Trakt (/trakt/…) and SIMKL (/simkl/…) APIs the app's accounts use: device-code login, the user's
// watchlist, watched history and paused playback, their activity times, writes and scrobbles. Node only, in memory,
// deterministic. Like the real services, a film, series or episode is one item whatever id names it (TMDB, IMDb or
// TVDB), and a SIMKL title has one status (plan to watch, watching, completed…): adding it to a list moves it.
//   import { start } from './server.mjs';  const m = await start();  …  await m.close();
//   node tests/trackers-mock/server.mjs [port]
// Test hooks (any prefix): POST /<svc>/__approve (the user entered the code), POST /<svc>/__seed {watchlist, watched,
// playback, library} (refs: {kind: 'movie' | 'show', ids, season?, episode?, at?, progress?, status?}; library: SIMKL
// titles with another status), POST /<svc>/__expire {refresh?} (the access token, and the refresh token, stop
// working), GET /<svc>/__state (what the account holds, every write and scrobble, and every request), POST /__reset.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const fresh = () => ({
  approved: false,
  token: '',
  refresh: '',
  /** Trakt: key → ref. SIMKL keeps titles instead of the watchlist (key → { ...ref, status, episodes }). */
  watchlist: new Map(),
  watched: new Map(),
  playback: new Map(),
  titles: new Map(),
  /** Activity times (ISO), bumped by every change. */
  acts: { all: '2026-01-01T00:00:00.000Z' },
  clock: Date.parse('2026-01-01T00:00:00Z'),
  writes: [],
  scrobbles: [],
  /** Every request: method, path, query, body (the app must send only ids, numbers, progress and times). */
  log: [],
});

const ep = (r) => (r.season !== undefined ? `:${r.season}:${r.episode}` : '');
const keyOf = (r) => `${r.kind}:${r.ids.tmdb ?? r.ids.imdb ?? r.ids.tvdb}${ep(r)}`;
const iso = (t) => new Date(t).toISOString();
const ids = (o) => {
  const out = {};
  for (const k of ['tmdb', 'imdb', 'tvdb']) if (o && o[k] !== undefined) out[k] = k === 'imdb' ? o[k] : Number(o[k]);
  return out;
};
const same = (a, b) =>
  a.kind === b.kind &&
  ep(a) === ep(b) &&
  ['tmdb', 'imdb', 'tvdb'].some((k) => a.ids[k] !== undefined && a.ids[k] === b.ids[k]);
/** The key of the item a ref names (by any id), else its own; the item learns the ref's ids. */
function find(map, r) {
  for (const [k, v] of map)
    if (same(v, r)) {
      v.ids = { ...r.ids, ...v.ids };
      return k;
    }
  return keyOf(r);
}
/** A change: the activity times it moves (`group.field` pairs) and `all` take the next tick. */
function bump(st, ...fields) {
  st.clock += 1000;
  const t = iso(st.clock);
  for (const f of fields) {
    const [g, k] = f.split('.');
    st.acts[g] = { ...st.acts[g], [k]: t, all: t };
  }
  st.acts.all = t;
  return st.clock;
}

/** Refs from a write body: { movies: [{ ids }], shows: [{ ids, seasons?: [{ number, episodes: [{ number }] }] }] }. */
function refsOf(body) {
  const out = [];
  for (const m of body.movies ?? [])
    out.push({ kind: 'movie', ids: ids(m.ids), at: Date.parse(m.watched_at) || Date.now() });
  for (const s of body.shows ?? []) {
    if (!s.seasons) out.push({ kind: 'show', ids: ids(s.ids), at: Date.now() });
    for (const se of s.seasons ?? [])
      for (const e of se.episodes ?? [])
        out.push({
          kind: 'show',
          ids: ids(s.ids),
          season: se.number,
          episode: e.number,
          at: Date.parse(e.watched_at) || Date.now(),
        });
  }
  return out;
}

/** Shows' watched episodes grouped as both services answer them. */
function shows(watched, stamp) {
  const by = new Map();
  for (const r of watched) {
    if (r.kind !== 'show') continue;
    let s = [...by.values()].find((x) => same(x, { kind: 'show', ids: r.ids }));
    if (!s)
      by.set(keyOf({ kind: 'show', ids: r.ids }), (s = { kind: 'show', ids: r.ids, last: 0, seasons: new Map() }));
    s.last = Math.max(s.last, r.at);
    const list = s.seasons.get(r.season) ?? [];
    list.push({ number: r.episode, [stamp]: iso(r.at) });
    s.seasons.set(r.season, list);
  }
  return [...by.values()].map((s) => ({
    last_watched_at: iso(s.last),
    show: { title: 'Mock show', ids: s.ids },
    seasons: [...s.seasons].map(([number, episodes]) => ({ number, episodes })),
  }));
}
const playback = (st) =>
  [...st.playback.values()].map((p, i) =>
    p.kind === 'movie'
      ? { id: i + 1, progress: p.progress, paused_at: iso(p.at), type: 'movie', movie: { ids: p.ids } }
      : {
          id: i + 1,
          progress: p.progress,
          paused_at: iso(p.at),
          type: 'episode',
          episode: { season: p.season, number: p.episode },
          show: { ids: p.ids },
        },
  );

// ── SIMKL's library: one entry per title, one status. ──
const block = (r) => (r.kind === 'movie' ? 'movies' : 'tv_shows');
function title(st, r) {
  const t = { kind: r.kind, ids: r.ids };
  const k = find(st.titles, t);
  let v = st.titles.get(k);
  if (!v) st.titles.set(k, (v = { ...t, status: '', added: 0, last: 0, changed: 0, episodes: new Map() }));
  return v;
}
function setStatus(st, v, status, at) {
  v.status = status;
  if (status === 'plantowatch') v.added = at;
  v.changed = bump(st, `${block(v)}.${status}`);
}
function watchSimkl(st, r) {
  const v = title(st, r);
  const at = r.at ?? Date.now();
  v.last = Math.max(v.last, at);
  if (r.kind === 'show') v.episodes.set(`${r.season}:${r.episode}`, at);
  setStatus(st, v, r.kind === 'movie' ? 'completed' : 'watching', 0);
}
function removeSimkl(st, r) {
  const k = find(st.titles, { kind: r.kind, ids: r.ids });
  const v = st.titles.get(k);
  if (!v) return;
  if (r.season !== undefined) {
    v.episodes.delete(`${r.season}:${r.episode}`);
    v.changed = bump(st, `${block(v)}.watching`);
    return;
  }
  st.titles.delete(k);
  bump(st, `${block(v)}.removed_from_list`);
}
function simklItem(v, idsOnly) {
  const body = { ids: v.ids };
  if (idsOnly) return v.kind === 'movie' ? { movie: body } : { show: body };
  const base = {
    status: v.status,
    added_to_watchlist_at: v.added ? iso(v.added) : null,
    last_watched_at: v.last ? iso(v.last) : null,
  };
  if (v.kind === 'movie') return { ...base, movie: body };
  const seasons = new Map();
  for (const [se, at] of v.episodes) {
    const [s, e] = se.split(':').map(Number);
    seasons.set(s, (seasons.get(s) ?? []).concat({ number: e, watched_at: iso(at) }));
  }
  return { ...base, show: body, seasons: [...seasons].map(([number, episodes]) => ({ number, episodes })) };
}

/** A scrobble: start and pause keep the progress (paused playback), stop at 80 % or more marks it watched. */
function scrobble(st, name, action, body) {
  const ref = body.movie
    ? { kind: 'movie', ids: ids(body.movie.ids) }
    : { kind: 'show', ids: ids(body.show?.ids), season: body.episode?.season, episode: body.episode?.number };
  st.scrobbles.push({ action, progress: body.progress, ...ref });
  const k = find(st.playback, ref);
  const pausedAt =
    name === 'trakt' ? `${ref.kind === 'movie' ? 'movies' : 'episodes'}.paused_at` : `${block(ref)}.playback`;
  if (action === 'stop' && body.progress >= 80) {
    st.playback.delete(k);
    bump(st, pausedAt);
    if (name === 'simkl') watchSimkl(st, { ...ref, at: Date.now() });
    else {
      st.watched.set(find(st.watched, ref), { ...ref, at: Date.now() });
      bump(st, ref.kind === 'movie' ? 'movies.watched_at' : 'episodes.watched_at');
    }
    return 'scrobble';
  }
  st.playback.set(k, { ...ref, progress: body.progress, at: Date.now() });
  bump(st, pausedAt);
  return action === 'stop' ? 'pause' : action;
}

/** A Trakt write. */
function write(st, op, body) {
  const refs = refsOf(body);
  st.writes.push({ op, refs });
  for (const r of refs) {
    if (op === 'watchlist') st.watchlist.set(find(st.watchlist, r), { ...r, at: Date.now() });
    if (op === 'unwatchlist') st.watchlist.delete(find(st.watchlist, r));
    if (op === 'history') st.watched.set(find(st.watched, r), r);
    if (op === 'unhistory') st.watched.delete(find(st.watched, r));
    if (op.indexOf('watchlist') >= 0) bump(st, `${r.kind}s.watchlisted_at`, 'watchlist.updated_at');
    else bump(st, r.kind === 'movie' ? 'movies.watched_at' : 'episodes.watched_at');
  }
}
/** A SIMKL write: add-to-list moves the title; history marks it watched; remove takes it (or episodes) off. */
function writeSimkl(st, op, body) {
  const refs = refsOf(body);
  st.writes.push({ op, refs });
  for (const r of refs) {
    if (op === 'watchlist') setStatus(st, title(st, r), 'plantowatch', Date.now());
    if (op === 'history') watchSimkl(st, r);
    if (op === 'unhistory') removeSimkl(st, r);
  }
}

function seed(st, name, body) {
  for (const r of body.playback ?? []) st.playback.set(find(st.playback, r), { at: Date.now(), ...r });
  if (name === 'trakt') {
    for (const list of ['watchlist', 'watched'])
      for (const r of body[list] ?? []) {
        const k = find(st[list], r);
        st[list].set(k, { at: Date.now(), ...r, ids: { ...st[list].get(k)?.ids, ...r.ids } });
      }
    bump(
      st,
      'movies.watchlisted_at',
      'movies.watched_at',
      'episodes.watched_at',
      'movies.paused_at',
      'watchlist.updated_at',
    );
    return;
  }
  for (const r of body.watched ?? []) watchSimkl(st, { at: Date.now(), ...r });
  for (const r of body.watchlist ?? []) setStatus(st, title(st, r), 'plantowatch', r.at ?? Date.now());
  for (const r of body.library ?? []) {
    const v = title(st, r);
    if (r.at) v.last = r.at;
    setStatus(st, v, r.status, 0);
  }
  bump(st, 'movies.playback');
}
function stateOf(st, name) {
  if (name === 'trakt') return { watchlist: [...st.watchlist.keys()], watched: [...st.watched.keys()] };
  const watchlist = [],
    watched = [],
    status = {};
  for (const [k, v] of st.titles) {
    status[k] = v.status;
    if (v.status === 'plantowatch') watchlist.push(k);
    if (v.kind === 'movie' && v.status === 'completed') watched.push(k);
    for (const se of v.episodes.keys()) watched.push(`${k}:${se}`);
  }
  return { watchlist, watched, status };
}

export async function start(port = 0) {
  const svc = { trakt: fresh(), simkl: fresh() };
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
      res.setHeader('Access-Control-Expose-Headers', 'X-Pagination-Page-Count');
      if (req.method === 'OPTIONS') return res.end();
      const url = new URL(req.url, 'http://x');
      const json = (o, status = 200) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json');
        res.end(o === undefined ? '' : JSON.stringify(o));
      };
      if (url.pathname === '/__reset') {
        svc.trakt = fresh();
        svc.simkl = fresh();
        return json({});
      }
      const [, name, ...rest] = url.pathname.split('/');
      const st = svc[name];
      if (!st) return json({ error: 'not found' }, 404);
      const path = '/' + rest.join('/');
      let body = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        return json({ error: 'bad json' }, 400);
      }
      if (!path.startsWith('/__')) st.log.push({ method: req.method, path, query: url.search, body });
      if (path === '/__approve') {
        st.approved = true;
        return json({});
      }
      // The service drops the access token (and the refresh token with `refresh: true`).
      if (path === '/__expire') {
        st.token = `${st.token}-expired`;
        if (body.refresh) st.refresh = '';
        return json({});
      }
      if (path === '/__seed') {
        seed(st, name, body);
        return json({});
      }
      if (path === '/__state')
        return json({
          ...stateOf(st, name),
          playback: [...st.playback.values()],
          writes: st.writes,
          scrobbles: st.scrobbles,
          log: st.log,
        });
      const auth = req.headers.authorization === `Bearer ${st.token}` && !!st.token;
      return name === 'trakt'
        ? trakt(st, req.method + ' ' + path, body, auth, json)
        : simkl(st, path, url, body, auth, json);
    });
  });

  function trakt(st, route, body, auth, json) {
    const path = route.slice(route.indexOf(' ') + 1);
    if (path === '/oauth/device/code')
      return json({
        device_code: 'trakt-device',
        user_code: 'MONK1234',
        verification_url: 'https://trakt.tv/activate',
        expires_in: 600,
        interval: 1,
      });
    if (path === '/oauth/device/token' || path === '/oauth/token') {
      if (path === '/oauth/device/token' && !st.approved) return json(undefined, 400);
      if (path === '/oauth/token' && body.refresh_token !== st.refresh) return json({ error: 'invalid_grant' }, 400);
      const n = st.log.length;
      st.token = `trakt-access-${n}`;
      st.refresh = `trakt-refresh-${n}`;
      return json({
        access_token: st.token,
        refresh_token: st.refresh,
        expires_in: 7 * 86400,
        created_at: Math.floor(Date.now() / 1000),
        token_type: 'bearer',
      });
    }
    if (path === '/oauth/revoke') {
      st.token = '';
      return json({});
    }
    if (!auth) return json({ error: 'unauthorized' }, 401);
    if (path === '/users/settings') return json({ user: { username: 'monk-tester', name: 'Monk Tester' } });
    if (path === '/sync/last_activities') return json(st.acts);
    if (route === 'GET /sync/watchlist')
      return json(
        [...st.watchlist.values()].map((r) => ({
          listed_at: iso(r.at),
          type: r.kind,
          [r.kind]: { title: 'Mock', ids: r.ids },
        })),
      );
    if (path === '/sync/watched/movies')
      return json(
        [...st.watched.values()]
          .filter((r) => r.kind === 'movie')
          .map((r) => ({ plays: 1, last_watched_at: iso(r.at), movie: { title: 'Mock', ids: r.ids } })),
      );
    if (path === '/sync/watched/shows') return json(shows(st.watched.values(), 'last_watched_at'));
    if (path === '/sync/playback') return json(playback(st));
    const w = /^\/sync\/(watchlist|history)(\/remove)?$/.exec(path);
    if (w) {
      write(st, (w[2] ? 'un' : '') + w[1], body);
      return json({ added: {}, deleted: {} }, 201);
    }
    const s = /^\/scrobble\/(start|pause|stop)$/.exec(path);
    if (s) return json({ action: scrobble(st, 'trakt', s[1], body), progress: body.progress }, 201);
    return json({ error: 'not found' }, 404);
  }

  function simkl(st, path, url, body, auth, json) {
    if (!url.searchParams.get('client_id')) return json({ error: 'client_id_failed' }, 400);
    if (path === '/oauth/pin')
      return json({
        result: 'OK',
        device_code: 'DEVICE_CODE',
        user_code: 'SMK42',
        verification_url: 'https://simkl.com/pin',
        expires_in: 900,
        interval: 1,
      });
    if (path === '/oauth/pin/SMK42') {
      if (!st.approved) return json({ result: 'KO', message: 'Authorization pending' });
      st.token = 'simkl-access';
      return json({ result: 'OK', access_token: st.token });
    }
    if (!auth) return json({ error: 'user_token_failed' }, 401);
    if (path === '/users/settings') return json({ user: { name: 'Monk Simkl' }, account: { id: 1 } });
    if (path === '/sync/activities') return json(st.acts);
    const all = /^\/sync\/all-items(?:\/(movies|shows|anime))?$/.exec(path);
    if (all) {
      const from = url.searchParams.get('date_from');
      const idsOnly = url.searchParams.get('extended') === 'ids_only';
      const out = { movies: [], shows: [], anime: [] };
      for (const v of st.titles.values()) {
        if (from && !(v.changed > Date.parse(from))) continue;
        out[v.kind === 'movie' ? 'movies' : 'shows'].push(simklItem(v, idsOnly));
      }
      if (all[1]) return json({ [all[1]]: out[all[1]] });
      return json(out);
    }
    if (path === '/sync/playback') return json(playback(st));
    if (path === '/sync/add-to-list') {
      writeSimkl(st, 'watchlist', body);
      return json({ added: {} }, 201);
    }
    const w = /^\/sync\/history(\/remove)?$/.exec(path);
    if (w) {
      writeSimkl(st, w[1] ? 'unhistory' : 'history', body);
      return json({ added: {} }, 201);
    }
    const s = /^\/scrobble\/(start|pause|stop)$/.exec(path);
    if (s) return json({ action: scrobble(st, 'simkl', s[1], body), progress: body.progress });
    return json({ error: 'not found' }, 404);
  }

  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    state: (name) => svc[name],
    close: () => new Promise((r) => server.close(() => r())),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const m = await start(Number(process.argv[2]) || 0);
  console.log(`trackers mock on ${m.url}`);
}
