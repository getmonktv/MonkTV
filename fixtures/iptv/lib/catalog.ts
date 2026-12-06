// The synthetic catalog. `buildCatalog({seed, scale})` precomputes only compact structure (typed arrays:
// category of each row, separator flags, epg index, version groups, multiplicities, episode prefix sums) and
// exposes row(i) functions that build each wire object on demand. Nothing holds a full list of objects, so the
// huge scale stays streamable. Counts follow a profile measured once on a real provider (no names, no addresses).
import { rng, mix, SALT, token } from './prng.ts';
import * as W from './words.ts';
import { ANCHOR } from './time.ts';

export const SCALES = {
  small: {
    live: 300,
    liveCats: 12,
    separators: 6,
    liveNullCat: 3,
    epgIds: 40,
    epgRows: 66,
    archive: 6,
    vodRows: 1200,
    vodUnique: 975,
    vodCats: 20,
    series: 200,
    seriesCats: 8,
    xmltvChannels: 150,
    xmltvWithProg: 20,
    apiEpgWithProg: 15,
    epgFrom: -1,
    epgTo: 1,
    bigIds: 0,
    m3u: { live: Infinity, vod: Infinity },
    seasons: [1, 3],
    eps: [3, 10],
    stalkerChannels: 60,
  },
  user: {
    live: 9086,
    liveCats: 90,
    separators: 161,
    liveNullCat: 24,
    epgIds: 992,
    epgRows: 2019,
    archive: 76,
    vodRows: 30809,
    vodUnique: 24985,
    vodCats: 328,
    series: 7463,
    seriesCats: 36,
    xmltvChannels: 4448,
    xmltvWithProg: 435,
    apiEpgWithProg: 356,
    epgFrom: -1,
    epgTo: 1,
    bigIds: 0,
    m3u: { live: Infinity, vod: Infinity },
    seasons: [1, 3],
    eps: [3, 10],
    stalkerChannels: 200,
  },
  huge: {
    live: 300000,
    liveCats: 600,
    separators: 2000,
    liveNullCat: 300,
    epgIds: 70000,
    epgRows: 90000,
    archive: 2500,
    vodRows: 150000,
    vodUnique: 121000,
    vodCats: 800,
    series: 30000,
    seriesCats: 100,
    xmltvChannels: 72000,
    xmltvWithProg: 1150,
    apiEpgWithProg: 1000,
    epgFrom: -1,
    epgTo: 6,
    bigIds: 2000,
    // TV stress M3U (measured shape): 9,086 live + 29,511 movies + every episode ≈ 273k entries, 86 % episodes.
    m3u: { live: 9086, vod: 29511 },
    seasons: [1, 2],
    eps: [3, 7],
    stalkerChannels: 500,
  },
} as const;
export type ScaleName = keyof typeof SCALES;
type Scale = (typeof SCALES)[ScaleName];

const LIVE_ID0 = 10001,
  VOD_ID0 = 1000001,
  EP_ID0 = 5000001,
  BIG = 2147483648;

function weightsToSizes(n: number, total: number, seed: number, salt: number, min: number) {
  const w = new Float64Array(n);
  let sum = 0;
  for (let c = 0; c < n; c++) {
    const r = rng(seed, salt, c);
    w[c] = Math.exp(r.f() * 4.2);
    sum += w[c]!;
  }
  const sizes = new Int32Array(n);
  let acc = 0;
  for (let c = 0; c < n; c++) {
    sizes[c] = Math.max(min, Math.round((w[c]! / sum) * total));
    acc += sizes[c]!;
  }
  // Fix rounding on the largest categories so the sum is exact.
  let c = 0;
  while (acc !== total) {
    const idx = c % n;
    c++;
    if (acc > total && sizes[idx]! > min) {
      sizes[idx]!--;
      acc--;
    } else if (acc < total) {
      sizes[idx]!++;
      acc++;
    }
  }
  return sizes;
}

function pickWeighted<T>(r: ReturnType<typeof rng>, items: readonly T[], weights: readonly number[]) {
  let sum = 0;
  for (const x of weights) sum += x;
  let v = r.f() * sum;
  for (let k = 0; k < items.length; k++) {
    v -= weights[k]!;
    if (v < 0) return items[k];
  }
  return items[items.length - 1];
}

/** Indices of the `count` rows with the smallest hash among `pool` (deterministic sample), in list order. */
function sample(pool: number[], count: number, seed: number, salt: number) {
  const keyed = pool.map((i) => [mix(seed, salt, i), i] as const);
  keyed.sort((a, b) => a[0] - b[0]);
  return keyed
    .slice(0, count)
    .map((x) => x[1])
    .sort((a, b) => a - b);
}

function brandName(b: number) {
  const a = W.BRAND_A.length,
    n = W.BRAND_B.length;
  const base = `${W.BRAND_A[b % a]} ${W.BRAND_B[Math.floor(b / a) % n]}`;
  const k = Math.floor(b / (a * n));
  return k ? `${base} ${k + 1}` : base;
}

function titleOf(seed: number, w: number) {
  const r = rng(seed, SALT.vodWork, w);
  let t = `${r.pick(W.TITLE_A)} ${r.pick(W.TITLE_W)}`;
  if (r.chance(0.55)) t += ` ${r.pick(W.TITLE_C)}`;
  if (r.chance(0.35)) t += ` ${r.pick(W.TITLE_W)}`;
  return { title: t, year: 1950 + Math.floor(r.f() * 77), plotSeed: mix(seed, SALT.vodWork, w + 7) };
}

export function plot(h: number, words = 18) {
  const r = rng(h, SALT.meta, 0);
  let s = '';
  for (let k = 0; k < words; k++) s += (k ? ' ' : '') + r.pick(W.PLOT_W);
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}

export function people(h: number, n: number) {
  const r = rng(h, SALT.meta, 1);
  const out: string[] = [];
  for (let k = 0; k < n; k++) out.push(`${r.pick(W.PEOPLE_F)} ${r.pick(W.PEOPLE_L)}`);
  return out;
}

export function buildCatalog({
  seed = 1,
  scale = 'small' as ScaleName,
  adult = false,
  base = 'http://localhost:4100',
  anchor = ANCHOR,
} = {}) {
  const S = SCALES[scale];
  if (!S) throw new Error(`unknown scale ${scale}`);
  const data = {
    seed,
    scale,
    S,
    adult,
    base,
    anchor,
    live: liveLayout(S, seed, adult),
    vod: vodLayout(S, seed, adult),
    series: seriesLayout(S, seed),
  };
  return { ...data, ...catalogApi(data) };
}
export type Catalog = ReturnType<typeof buildCatalog>;

// ---------- live ----------
function liveLayout(S: Scale, seed: number, adult: boolean) {
  {
    const N = S.live,
      C = S.liveCats,
      nonNull = N - S.liveNullCat;
    const sizes = weightsToSizes(C, nonNull, seed, SALT.liveCat, 3);
    const catOf = new Int32Array(N).fill(-1);
    const isSep = new Uint8Array(N);
    let i = 0;
    for (let c = 0; c < C; c++) {
      const seps = Math.floor(S.separators / C) + (c < S.separators % C ? 1 : 0);
      const start = i;
      for (let k = 0; k < sizes[c]!; k++) catOf[i++] = c;
      for (let s = 0; s < seps; s++) isSep[start + Math.floor((s * sizes[c]!) / Math.max(seps, 1))] = 1;
    }
    const pool = [];
    for (let r = 0; r < N; r++) if (!isSep[r]) pool.push(r);
    const epgRows = sample(pool, S.epgRows, seed, SALT.epg);
    const epgIdx = new Int32Array(N).fill(-1);
    const epgBase = new Int32Array(S.epgIds).fill(-1);
    epgRows.forEach((r, ord) => {
      const e = Math.floor((ord * S.epgIds) / epgRows.length);
      epgIdx[r] = e;
    });
    // Non-separator ordinal → variant base (≈ 0.726 groups per channel).
    const ord = new Int32Array(N);
    for (let r = 0, k = 0; r < N; r++) ord[r] = isSep[r] ? -1 : k++;
    for (const r of epgRows) {
      const e = epgIdx[r]!;
      if (epgBase[e]! < 0) epgBase[e] = Math.floor(ord[r]! * 0.726);
    }
    // Archive channels: among rows whose epg id has programmes.
    const archPool = epgRows.filter((r) => epgIdx[r]! < S.apiEpgWithProg);
    const archRows = new Set(sample(archPool, Math.min(S.archive, archPool.length), seed, SALT.epg + 1));
    const catNames: string[] = [];
    const flags = [W.FLAGS.it, W.FLAGS.world, W.FLAGS.us, W.FLAGS.ch, W.FLAGS.ca];
    for (let c = 0; c < C; c++) {
      const r = rng(seed, SALT.liveCat, c + 100000);
      const flag = pickWeighted(r, flags, [128, 35, 21, 4, 1]);
      const word = W.LIVE_CAT_WORDS[c % W.LIVE_CAT_WORDS.length];
      const tier = Math.floor(c / W.LIVE_CAT_WORDS.length);
      const suffix =
        tier === 0 ? '' : tier <= W.LIVE_CAT_FEEDS.length ? ` ${W.LIVE_CAT_FEEDS[tier - 1]}` : ` ${tier + 1}`;
      catNames.push(`${flag} ${word}${suffix}`);
    }
    if (adult) catNames.push(...W.ADULT_CAT_NAMES.slice(0, 2).map((n) => `${W.FLAGS.world} ${n}`));
    const adultRows = adult ? Math.max(4, Math.round(N * 0.002)) : 0;
    return { count: N + adultRows, catOf, isSep, epgIdx, epgBase, archRows, catNames, adultRows, ord };
  }
}

// ---------- vod ----------
function vodLayout(S: Scale, seed: number, adult: boolean) {
  {
    const N = S.vodUnique,
      R = S.vodRows,
      C = S.vodCats;
    const work = new Uint32Array(N),
      tag = new Uint8Array(N),
      mult = new Uint8Array(N),
      prim = new Uint16Array(N),
      tm = new Uint8Array(N),
      ext = new Uint8Array(N);
    let w = -1,
      prevTagged = false;
    const tagged = 0.847,
      dup = 0.1265;
    for (let j = 0; j < N; j++) {
      const r = rng(seed, SALT.vod, j);
      const hasT = r.chance(tagged);
      if (hasT && prevTagged && r.chance(dup / (1 - dup)) && tag[j - 1]! < 3) {
        work[j] = w;
        tag[j] = tag[j - 1]! + 1;
      } else {
        work[j] = ++w;
        tag[j] = 0;
      }
      prevTagged = hasT;
      tm[j] = hasT ? (r.chance(0.012) ? 2 : 1) : r.chance(0.5) ? 0 : 3; // 0 '', 1 ok, 2 mis-tagged, 3 "0"
      mult[j] = 1;
      prim[j] = Math.floor(Math.pow(r.f(), 1.8) * C);
      const e = r.f();
      ext[j] = j % 5000 === 17 ? 9 : tag[j]! > 0 ? 2 : e < 0.64 ? 1 : e < 0.992 ? 2 : 3; // 1 mp4 2 mkv 3 avi 9 junk
    }
    // Multiplicity: streams appear in up to 5 categories; the sum is exactly R.
    let extra = R - N;
    for (let k = 0; extra > 0; k++) {
      const j = mix(seed, SALT.vod + 5, k) % N;
      if (mult[j]! < 5) {
        mult[j]!++;
        extra--;
      }
    }
    const rowStart = new Uint32Array(N + 1);
    for (let j = 0; j < N; j++) rowStart[j + 1] = rowStart[j]! + mult[j]!;
    const catNames: string[] = [];
    for (let c = 0; c < C; c++) {
      const word = W.VOD_CAT_WORDS[c % W.VOD_CAT_WORDS.length];
      const tier = Math.floor(c / W.VOD_CAT_WORDS.length);
      catNames.push(`${W.FLAGS.it} ${tier ? `Saga: ${W.TITLE_W[(c * 7) % W.TITLE_W.length]} ${tier}` : word}`);
    }
    if (adult) catNames.push(`${W.FLAGS.it} ${W.ADULT_CAT_NAMES[2]}`, `${W.FLAGS.it} ${W.ADULT_CAT_NAMES[3]}`);
    return {
      unique: N,
      rows: R,
      works: w + 1,
      work,
      tag,
      mult,
      prim,
      tm,
      ext,
      rowStart,
      catNames,
      adultRows: adult ? Math.max(4, Math.round(N * 0.002)) : 0,
    };
  }
}

// ---------- series ----------
function seriesLayout(S: Scale, seed: number) {
  {
    const N = S.series;
    const epCount = new Uint32Array(N),
      seasons = new Uint8Array(N);
    for (let s = 0; s < N; s++) {
      const r = rng(seed, SALT.series, s);
      if (s === 0) {
        seasons[s] = 1;
        epCount[s] = 2;
        continue;
      }
      if (s === 1) {
        seasons[s] = 20;
        epCount[s] = 1700;
        continue;
      }
      if (s % 226 === 225) {
        seasons[s] = 1;
        epCount[s] = 0;
        continue;
      }
      seasons[s] = r.int(S.seasons[0], S.seasons[1]);
      epCount[s] = seasons[s]! * r.int(S.eps[0], S.eps[1]);
    }
    const epStart = new Uint32Array(N + 1);
    for (let s = 0; s < N; s++) epStart[s + 1] = epStart[s]! + epCount[s]!;
    const catNames: string[] = [];
    for (let c = 0; c < S.seriesCats; c++) {
      const word = W.SERIES_CAT_WORDS[c % W.SERIES_CAT_WORDS.length];
      const tier = Math.floor(c / W.SERIES_CAT_WORDS.length);
      const flag = c === 1 ? W.FLAGS.de : c === 2 ? W.FLAGS.us : W.FLAGS.it;
      catNames.push(`${flag} ${word}${tier ? ` ${tier + 1}` : ''}`);
    }
    return { count: N, epCount, seasons, epStart, episodes: epStart[N]!, catNames };
  }
}

const EXT = ['', 'mp4', 'mkv', 'avi'];
const JUNK = ['null]', 'p44', 'e76', 'jpg', 'null]'];

function catalogApi(cat: {
  seed: number;
  S: Scale;
  base: string;
  live: ReturnType<typeof liveLayout>;
  vod: ReturnType<typeof vodLayout>;
  series: ReturnType<typeof seriesLayout>;
}) {
  const { seed, S, base } = cat;
  const L = cat.live,
    V = cat.vod,
    SR = cat.series;
  const bigFrom = (n: number, big: number) => (big ? n - big : Infinity);

  const liveId = (i: number) => (i >= bigFrom(S.live, S.bigIds) ? BIG + i * 2 : LIVE_ID0 + i * 2);
  const vodId = (j: number) => (j >= bigFrom(V.unique, S.bigIds >> 2) ? BIG + 1000000 + j * 2 : VOD_ID0 + j * 2);
  const seriesId = (s: number) => 1 + s;
  const episodeId = (s: number, e: number) => EP_ID0 + SR.epStart[s]! + e;
  const liveIndex = (id: number) => {
    const i = id >= BIG ? (id - BIG) / 2 : (id - LIVE_ID0) / 2;
    return Number.isInteger(i) && i >= 0 && i < L.count && liveId(i) === id ? i : -1;
  };
  const vodIndex = (id: number) => {
    const j = id >= BIG ? (id - BIG - 1000000) / 2 : (id - VOD_ID0) / 2;
    return Number.isInteger(j) && j >= 0 && j < V.unique + V.adultRows && vodId(j) === id ? j : -1;
  };
  const seriesIndex = (id: number) => (Number.isInteger(id) && id >= 1 && id <= SR.count ? id - 1 : -1);
  const episodeIndex = (id: number) => {
    const k = id - EP_ID0;
    if (!Number.isInteger(k) || k < 0 || k >= SR.episodes) return null;
    let lo = 0,
      hi = SR.count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (SR.epStart[mid]! <= k) lo = mid;
      else hi = mid - 1;
    }
    return { s: lo, e: k - SR.epStart[lo]! };
  };

  const epgId = (e: number) => {
    if (e < 0) return null;
    const b = L.epgBase[e]! >= 0 ? L.epgBase[e]! : e;
    const n = brandName(b);
    return e % 5 === 0 ? `${n.replace(/ /g, '')}.it` : `${n} ${['FHD', 'HD', '4K', 'SD'][e % 4]}`;
  };
  const epgName = (e: number) => brandName(L.epgBase[e]! >= 0 ? L.epgBase[e]! : e);
  const icon = (h: number, kind: 'poster' | 'backdrop' | 'logo') => {
    const t = token(h, 10);
    if (kind === 'poster') return `https://image.tmdb.org/t/p/w600_and_h900_bestv2/${t}${token(h + 1, 14)}.jpg`;
    if (kind === 'backdrop') return `https://image.tmdb.org/t/p/w1280/${t}${token(h + 2, 14)}.jpg`;
    const p = h % 7;
    return p < 5 ? `${base}/logos/${'abcde'[p]}/${t}.png` : `https://img${p}.example.invalid/ch/${t}.png`;
  };

  function liveName(i: number) {
    const r = rng(seed, SALT.live, i);
    if (L.isSep[i]) {
      const w = W.LIVE_CAT_WORDS[(i * 13) % W.LIVE_CAT_WORDS.length];
      return { name: r.pick(W.SEPARATOR_STYLES)(`Top ${w}`), radio: false };
    }
    let n = brandName(Math.floor(L.ord[i]! * 0.726));
    let radio = false;
    const q = pickWeighted(
      r,
      [...W.QUALITY.map((x) => x[0]), ''],
      [...W.QUALITY.map((x) => x[1]), 1 - W.QUALITY.reduce((a, x) => a + x[1], 0)],
    );
    if (q) n += ` ${q}`;
    if (r.chance(0.024)) n += ` +${r.int(1, 3)}`;
    if (r.chance(0.057)) n += ' (D)';
    else if (r.chance(0.007)) n += ' (F)';
    const p = r.f();
    if (p < 0.223) n = `${pickWeighted(r, W.PREFIXES, W.PREFIX_W)} ${n}`;
    else if (p < 0.23) n = `IT| ${n}`;
    else if (p < 0.282) {
      const f = r.pick(W.FEEDS);
      radio = f === '[DAB]';
      n = `${f} ${n}`;
    }
    if (r.chance(0.38)) n = n.toUpperCase();
    if (r.chance(0.014)) n = n.replace(' ', '  ');
    if (r.chance(0.007)) n += ' ';
    return { name: n, radio };
  }

  /** get_live_streams row i (wire shape, string/number mixes). */
  function liveRow(i: number) {
    const r = rng(seed, SALT.live, i + 1e7);
    if (i >= S.live) {
      // adult fixture rows
      const c = L.catNames.length - 1 - (i % 2);
      return {
        num: i + 1,
        name: `XXX Notte ${i - S.live + 1}`,
        stream_type: 'live',
        stream_id: liveId(i),
        stream_icon: '',
        epg_channel_id: null,
        added: '1700000000',
        is_adult: 1,
        category_id: String(c + 1),
        category_ids: [c + 1],
        custom_sid: null,
        tv_archive: 0,
        direct_source: '',
        tv_archive_duration: 0,
      };
    }
    const { name, radio } = liveName(i);
    const c = L.catOf[i]!;
    const e = L.epgIdx[i]!;
    const arch = L.archRows.has(i);
    const archDays = arch ? (i % 19 === 0 ? 7 : i % 13 === 0 ? 2 : 3) : 0;
    return {
      num: i + 1,
      name,
      stream_type: radio ? 'radio_streams' : r.chance(0.038) ? 'created_live' : 'live',
      stream_id: liveId(i),
      stream_icon: r.chance(0.06) ? '' : icon(mix(seed, SALT.live, i), 'logo'),
      epg_channel_id: e >= 0 ? epgId(e) : r.chance(0.3) ? '' : null,
      added: String(1452000000 + (mix(seed, 3, i) % 343000000)),
      is_adult: i % 2 ? 0 : '0',
      category_id: c >= 0 ? String(c + 1) : null,
      category_ids: c >= 0 ? [c + 1] : [],
      custom_sid: r.chance(0.005) ? `:0:1:${token(mix(seed, 4, i), 4)}:1:2:3:0:0:0:` : '',
      tv_archive: arch ? 1 : 0,
      direct_source: '',
      tv_archive_duration: arch ? (i % 2 ? archDays : String(archDays)) : i % 3 ? 0 : '0',
    };
  }

  function vodName(j: number) {
    const w = V.work[j]!;
    const { title, year } = titleOf(seed, w);
    const r = rng(seed, SALT.vod, j + 5e6);
    let n = title;
    const withYear = mix(seed, SALT.vodWork, w + 3) % 100 < 65;
    if (withYear) n += ` (${year})`;
    const t = V.tag[j];
    if (t === 1) n += ' FHD';
    else if (t === 2) n += ' 4K';
    else if (t === 3) n += r.chance(0.97) ? ' SUB ITA' : ' SUB-ITA';
    else if (r.chance(0.06)) n += ' FHD';
    if (r.chance(0.002)) n += ' 3D';
    if (r.chance(0.05)) n = `[K] ${n}`;
    if (r.chance(0.036)) n += ' - ';
    if (r.chance(0.035)) n = n.replace(' ', '  ');
    return { name: n, title, year };
  }
  const vodTmdb = (j: number) => {
    const t = V.tm[j],
      w = V.work[j]!;
    if (t === 0) return '';
    if (t === 3) return '0';
    const id = tmdbOfWork(t === 2 ? (w + 7919) % V.works : w);
    return j % 677 === 3 ? id : String(id); // 45-in-30k numbers among strings
  };
  const vodExt = (j: number) => (V.ext[j] === 9 ? 'jpg' : EXT[V.ext[j] ?? 0]);
  const vodCats = (j: number) => {
    const cats = [V.prim[j]!];
    for (let k = 1; k < V.mult[j]!; k++) {
      let c = mix(seed, SALT.vod + 9, j * 8 + k) % S.vodCats;
      while (cats.includes(c)) c = (c + 1) % S.vodCats;
      cats.push(c);
    }
    return cats;
  };
  /** The VOD list has one row per (stream, category); `k` picks which copy. */
  function vodRow(j: number, k: number) {
    if (j >= V.unique) {
      const c = V.catNames.length - 1 - (j % 2);
      return {
        num: V.rows + (j - V.unique) + 1,
        name: `Notte Proibita ${j - V.unique + 1} (2020)`,
        title: `Notte Proibita ${j - V.unique + 1}`,
        year: '2020',
        stream_type: 'movie',
        stream_id: vodId(j),
        stream_icon: '',
        rating: '',
        rating_5based: 0,
        added: '1700000000',
        is_adult: 1,
        category_id: c + 1,
        category_ids: [c + 1],
        container_extension: 'mp4',
        custom_sid: '',
        direct_source: '',
        tmdb: '',
        trailer: '',
      };
    }
    const { name, title, year } = vodName(j);
    const r = rng(seed, SALT.vod, j + 9e6);
    const rating = r.chance(0.826) ? Math.round(r.f() * 100) / 10 : 0;
    const cats = vodCats(j);
    return {
      num: V.rowStart[j]! + k + 1,
      name,
      title,
      year: String(year),
      stream_type: 'movie',
      stream_id: vodId(j),
      stream_icon: r.chance(0.001) ? '' : icon(mix(seed, SALT.vod, j), 'poster'),
      rating: rating ? (j % 9 ? String(rating) : rating) : '',
      rating_5based: j % 2 ? Math.round(rating * 5) / 10 : String(Math.round(rating * 5) / 10),
      added: String(1499000000 + (mix(seed, 5, j) % 296000000)),
      is_adult: 0,
      category_id: cats[k]! + 1,
      category_ids: cats.map((c) => c + 1),
      container_extension: vodExt(j),
      custom_sid: r.chance(0.068) ? '0' : '',
      direct_source: '',
      tmdb: vodTmdb(j),
      trailer: r.chance(0.325) ? token(mix(seed, 6, j), 11) : '',
    };
  }

  function seriesName(s: number) {
    const { title, year } = titleOf(seed ^ 0x5eed, s);
    const r = rng(seed, SALT.series, s + 3e6);
    let n = title;
    const y = r.f();
    if (y < 0.33) n += ` (${year})`;
    else if (y < 0.403) n += ` (${year}-${Math.min(2026, year + r.int(1, 4))})`;
    if (r.chance(0.033)) n += ' SUB ITA';
    return { name: n, title, year };
  }
  const seriesTmdb = (s: number) => {
    const r = rng(seed, SALT.series, s + 4e6);
    if (r.chance(0.159)) return '0';
    return s % 101 === 7 ? tmdbOfSeries(s) : String(tmdbOfSeries(s));
  };
  function seriesRow(s: number) {
    const { name, year } = seriesName(s);
    const r = rng(seed, SALT.series, s + 5e6);
    const h = mix(seed, SALT.series, s);
    const c = s === 5 ? -1 : Math.floor(Math.pow(r.f(), 1.5) * S.seriesCats);
    const rating = r.chance(0.732) ? Math.round(r.f() * 100) / 10 : 0;
    const date = `${year}-${String(1 + (h % 12)).padStart(2, '0')}-${String(1 + (h % 28)).padStart(2, '0')}`;
    return {
      num: s + 1,
      name,
      series_id: seriesId(s),
      cover: icon(h, 'poster'),
      plot: r.chance(0.753) ? plot(h, 30) : '',
      cast: r.chance(0.757) ? people(h, 4).join(', ') : '',
      director: r.chance(0.398) ? people(h + 1, 1)[0] : '',
      genre: r.chance(0.968) ? `${r.pick(W.GENRES)}, ${r.pick(W.GENRES)}` : '',
      releaseDate: r.chance(0.84) ? date : '',
      release_date: date,
      last_modified: String(1600000000 + (h % 195000000)),
      rating: rating ? String(rating) : '',
      rating_5based: s % 2 ? Math.round(rating * 5) / 10 : String(Math.round(rating * 5) / 10),
      backdrop_path: r.chance(0.991) ? [icon(h + 3, 'backdrop')] : [],
      youtube_trailer: r.chance(0.383) ? token(h + 4, 11) : '',
      episode_run_time: r.chance(0.56) ? String(r.int(20, 60)) : '',
      category_id: c >= 0 ? String(c + 1) : null,
      category_ids: c >= 0 ? [c + 1] : [],
      tmdb: seriesTmdb(s),
    };
  }
  /** Episode (season, ep) layout of series s: seasons of near-equal size. */
  function episodeAt(s: number, e: number) {
    const n = SR.epCount[s]!,
      seasons = SR.seasons[s]!;
    const per = Math.ceil(n / seasons);
    return { season: 1 + Math.floor(e / per), ep: 1 + (e % per) };
  }
  function episodeExt(s: number, e: number) {
    if (s === 2 && e < 5) return JUNK[e] ?? 'mkv';
    const h = mix(seed, SALT.episode, SR.epStart[s]! + e);
    return h % 100 < 76 ? 'mp4' : h % 100 < 99 ? 'mkv' : 'avi';
  }

  const tmdbOfWork = (w: number) => 10000 + w * 3;
  const workOfTmdb = (id: number) => {
    const w = (id - 10000) / 3;
    return Number.isInteger(w) && w >= 0 && w < V.works ? w : -1;
  };
  const tmdbOfSeries = (s: number) => 200000 + s * 3;
  const seriesOfTmdb = (id: number) => {
    const s = (id - 200000) / 3;
    return Number.isInteger(s) && s >= 0 && s < SR.count ? s : -1;
  };
  const firstStreamOfWork = (w: number) => {
    // works are assigned in increasing order; binary search
    let lo = 0,
      hi = V.unique - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (V.work[mid]! < w) lo = mid + 1;
      else hi = mid;
    }
    return V.work[lo] === w ? lo : -1;
  };

  return {
    ids: { liveId, vodId, seriesId, episodeId, liveIndex, vodIndex, seriesIndex, episodeIndex },
    epgId,
    epgName,
    icon,
    liveRow,
    liveName,
    vodRow,
    vodName,
    vodCats,
    vodExt,
    seriesRow,
    seriesName,
    episodeAt,
    episodeExt,
    tmdbOfWork,
    workOfTmdb,
    tmdbOfSeries,
    seriesOfTmdb,
    firstStreamOfWork,
    titleOf: (w: number) => titleOf(seed, w),
    seriesTitleOf: (s: number) => titleOf(seed ^ 0x5eed, s),
  };
}
