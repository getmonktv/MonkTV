// EPG: deterministic programme schedule per XMLTV channel, the XMLTV writer, and the Xtream short-EPG /
// simple-data-table shapes. Programmes carry real panels' defects on purpose: exact duplicates, same-title
// overlaps (shifted by 1-3 min), different-title overlaps, 'EPG non disponibile' fillers, entities, CDATA.
import { rng, mix, SALT } from './prng.ts';
import { PROG_W } from './words.ts';
import { xmltvTime, localString } from './time.ts';
import { type Catalog, plot } from './catalog.ts';

const FILLER = 'EPG non disponibile';
const DUR = [15, 30, 30, 45, 45, 60, 60, 60, 90, 90];

/** A programme; `dup` marks the defect copies (1 exact, 2 same title shifted, 3 another title overlapping). */
interface Programme {
  start: number;
  stop: number;
  title: string;
  desc: string;
  k: number;
  dup?: number;
}

/** XMLTV channel table: API epg ids first (all but the last one are declared), then extra channels. */
export function channelTable(cat: Catalog) {
  const S = cat.S;
  const declaredApi = S.epgIds - 1;
  const extraWithProg = S.xmltvWithProg - S.apiEpgWithProg;
  return {
    count: S.xmltvChannels,
    id(x: number) {
      return x < declaredApi ? (cat.epgId(x) ?? '') : `Extra${x - declaredApi + 1}.xx`;
    },
    name(x: number) {
      return x < declaredApi ? cat.epgName(x) : `Canale Extra ${x - declaredApi + 1}`;
    },
    hasProg(x: number) {
      return x < S.apiEpgWithProg || (x >= declaredApi && x - declaredApi < extraWithProg);
    },
    /** XMLTV channel index of API epg index e, or -1 if undeclared. */
    ofEpg(e: number) {
      return e >= 0 && e < declaredApi ? e : -1;
    },
  };
}

/** The channel that airs the mock's live Serie A game (tests/iptv-mock's ESPN scoreboard: Granito FC - Ebano United,
 *  started 67 minutes ago), from an hour before the anchor to two after, in place of what it had. */
const MATCH_CHANNEL = 2;
const MATCH_TITLE = 'Serie A: Granito - Ebano';
/** The channel with an archive that aired yesterday's cup game (the same scoreboard's Mirto - Salvia, 24 hours before
 *  the anchor). */
const CUP_CHANNEL = 4;
const CUP_TITLE = 'Coppa Italia: Mirto - Salvia';

/**
 * Programmes of XMLTV channel x in [from, to) (epoch seconds), sorted by start, defects included when
 * `defects` is true. Walks from a fixed origin (anchor - 8 days) so any window is reproducible.
 */
function programmes(cat: Catalog, x: number, from: number, to: number, defects = true) {
  const out = schedule(cat, x, from, to, defects);
  if (x !== MATCH_CHANNEL && x !== CUP_CHANNEL) return out;
  const live = x === MATCH_CHANNEL;
  const start = cat.anchor - (live ? 3600 : 86400 + 900),
    stop = start + 3 * 3600;
  const kept = out.filter((p) => p.stop <= start || p.start >= stop);
  if (stop > from && start < to) kept.push({ start, stop, title: live ? MATCH_TITLE : CUP_TITLE, desc: '', k: -1 });
  return kept.sort((a, b) => a.start - b.start);
}

function schedule(cat: Catalog, x: number, from: number, to: number, defects: boolean) {
  const out: Programme[] = [];
  const origin = cat.anchor - 8 * 86400;
  let t = origin + (mix(cat.seed, SALT.prog, x) % 1800);
  let k = 0;
  while (t < to) {
    const r = rng(cat.seed, SALT.prog, x * 4096 + (k & 4095) + Math.floor(k / 4096) * 7919);
    const dur = r.pick(DUR) * 60;
    const stop = t + dur;
    if (stop > from) {
      const filler = r.chance(0.0045);
      const title = filler ? FILLER : progTitle(r, k);
      const p = {
        start: t,
        stop,
        title,
        desc: filler ? '' : plot(mix(cat.seed, SALT.prog + 1, x * 9973 + k), 10 + (k % 9)),
        k,
      };
      out.push(p);
      if (defects && !filler) {
        const d = r.f();
        if (d < 0.098) out.push({ ...p, dup: 1 });
        else if (d < 0.3) {
          const sh = r.int(1, 3) * 60;
          out.push({ ...p, start: t + sh, stop: stop + sh, dup: 2 });
        } else if (d < 0.5) {
          const sh = r.int(5, 20) * 60;
          out.push({ ...p, start: t + sh, stop: Math.max(stop, t + sh + 600), title: progTitle(r, k + 1), dup: 3 });
        }
      }
    }
    t = stop;
    k++;
  }
  return out;
}

function progTitle(r: ReturnType<typeof rng>, k: number) {
  const base = r.pick(PROG_W);
  const v = k % 23;
  if (v === 3) return `${base} & Amici`;
  if (v === 7) return `"${base}" <Speciale>`;
  if (v === 11) return 'Caffè Insieme';
  return k % 4 ? base : `${base} - Ep. ${1 + (k % 40)}`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escTitle = (s: string) =>
  s === 'Caff\u00e8 Insieme' ? 'Caff&#232; Insieme' : s.charAt(0) === '"' ? esc(s).replace(/&quot;/g, '&#34;') : esc(s);

/** XMLTV document as string chunks. `days` overrides the scale window ([from, to] in days around anchor). */
export function* xmltv(cat: Catalog, o: { days?: [number, number]; channels?: number[] } = {}) {
  const ch = channelTable(cat);
  const [fd, td] = o.days ?? [cat.S.epgFrom, cat.S.epgTo];
  const from = cat.anchor + fd * 86400,
    to = cat.anchor + td * 86400;
  let buf =
    '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE tv SYSTEM "xmltv.dtd">\n<tv generator-info-name="tuo-fixture" generator-info-url="">\n';
  const only = o.channels; // optional subset (array of x)
  const list = only ?? null;
  const n = list ? list.length : ch.count;
  for (let a = 0; a < n; a++) {
    const x = list ? list[a]! : a;
    buf += `  <channel id="${esc(ch.id(x))}">\n    <display-name>${esc(ch.name(x))}</display-name>\n    <icon src="${esc(cat.icon(mix(cat.seed, SALT.epg, x), 'logo'))}" />\n  </channel>\n`;
    if (buf.length > 65536) {
      yield buf;
      buf = '';
    }
  }
  for (let a = 0; a < n; a++) {
    const x = list ? list[a]! : a;
    if (!ch.hasProg(x)) continue;
    const id = esc(ch.id(x));
    for (const p of programmes(cat, x, from, to)) {
      buf += `  <programme start="${xmltvTime(p.start)}" stop="${xmltvTime(p.stop)}" channel="${id}">\n    <title>${escTitle(p.title)}</title>\n`;
      if (p.desc)
        buf +=
          p.k % 50 === 0
            ? `    <desc><![CDATA[${p.desc} <b>&</b> altro]]></desc>\n`
            : `    <desc>${esc(p.desc)}</desc>\n`;
      buf += '  </programme>\n';
      if (buf.length > 65536) {
        yield buf;
        buf = '';
      }
    }
  }
  yield buf + '</tv>\n';
}

/** Count channels / programmes without rendering (for tests and manifests). */
export function xmltvCounts(cat: Catalog) {
  const ch = channelTable(cat);
  const from = cat.anchor + cat.S.epgFrom * 86400,
    to = cat.anchor + cat.S.epgTo * 86400;
  let withProg = 0,
    progs = 0,
    fillers = 0,
    dups = 0;
  for (let x = 0; x < ch.count; x++) {
    if (!ch.hasProg(x)) continue;
    withProg++;
    for (const p of programmes(cat, x, from, to)) {
      progs++;
      if (p.title === FILLER) fillers++;
      if (p.dup === 1) dups++;
    }
  }
  return { channels: ch.count, withProg, programmes: progs, fillers, exactDuplicates: dups };
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

function listing(cat: Catalog, p: Programme, streamId: number, epgId: string | null, now: number, archive?: boolean) {
  return {
    id: String(100000 + (mix(cat.seed, SALT.prog + 2, p.start ^ streamId) % 899999)),
    epg_id: String(1 + (streamId % 50)),
    title: b64(p.title),
    lang: 'it',
    start: localString(p.start),
    end: localString(p.stop),
    description: b64(p.desc),
    channel_id: epgId ?? '',
    start_timestamp: String(p.start),
    stop_timestamp: String(p.stop),
    stream_id: String(streamId),
    ...(archive === undefined
      ? {}
      : { now_playing: p.start <= now && now < p.stop ? 1 : 0, has_archive: archive && p.stop <= now ? 1 : 0 }),
  };
}

function fillerRows(now: number, n: number) {
  const rows: Programme[] = [];
  const t0 = Math.floor(now / 3600) * 3600;
  for (let k = 0; k < n; k++)
    rows.push({ start: t0 + k * 3600, stop: t0 + (k + 1) * 3600, title: FILLER, desc: '', k });
  return rows;
}

/** get_short_epg: next 4 listings from `now` (the panel ignores `limit` above 4). */
export function shortEpg(cat: Catalog, streamId: number, now: number, limit: number | string | null = 4) {
  const i = cat.ids.liveIndex(streamId);
  if (i < 0) return { epg_listings: [] };
  const e = cat.live.epgIdx[i] ?? -1;
  const ch = channelTable(cat);
  const x = ch.ofEpg(e);
  const n = Math.min(4, Math.max(1, Number(limit) || 4));
  let progs = x >= 0 && ch.hasProg(x) ? programmes(cat, x, now, now + 12 * 3600).slice(0, n) : fillerRows(now, n);
  if (!progs.length) progs = fillerRows(now, n);
  return { epg_listings: progs.map((p) => listing(cat, p, streamId, cat.epgId(e), now)) };
}

/** get_simple_data_table: 7 days back (archive) to 1 day ahead. */
export function simpleDataTable(cat: Catalog, streamId: number, now: number) {
  const i = cat.ids.liveIndex(streamId);
  if (i < 0) return { epg_listings: [] };
  const e = cat.live.epgIdx[i] ?? -1;
  const ch = channelTable(cat);
  const x = ch.ofEpg(e);
  if (x < 0 || !ch.hasProg(x)) return { epg_listings: [] };
  const arch = cat.live.archRows.has(i);
  return {
    epg_listings: programmes(cat, x, now - 7 * 86400, now + 86400, false).map((p) =>
      listing(cat, p, streamId, cat.epgId(e), now, arch),
    ),
  };
}
