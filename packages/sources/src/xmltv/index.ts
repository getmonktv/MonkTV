// Streaming XMLTV ingest: bytes → gzip sniff (native DecompressionStream, else fflate) → charset → SAX (htmlparser2) →
// only programmes of owned channels inside their window → per-channel trim and dedupe → compact GuideData. Unowned
// programmes are skipped while parsing, so memory stays bounded on 100 MB guides; a kept programme is a place in its
// channel's arrays, and its title and description are copies (own), each text once. Loaded only during a sync.
import { Parser } from 'htmlparser2';
import { bounded, concat, eachText, get, isTimeout } from '../core/http';
import type { Body } from '../core/http';
import type { GuideChannels } from '../core/library';
import type { Meter } from '../core/progress';
import { abortError, isAbort, own, pacer } from '../core/util';
import { SourceError } from '../types';
import type { GuideError } from '../types';
import { TextPages } from './guide';
import type { GuideData, TextPage } from './guide';

/** The programmes of one XMLTV channel, in parallel arrays (no object per programme), in the order they came. */
export class Progs {
  start: number[] = [];
  stop: number[] = [];
  title: string[] = [];
  desc: string[] = [];
  get length(): number {
    return this.start.length;
  }
  push(start: number, stop: number, title: string, desc: string): void {
    this.start.push(start);
    this.stop.push(stop);
    this.title.push(title);
    this.desc.push(desc);
  }
  /** The programmes at these places, in this order. */
  pick(ix: number[]): Progs {
    const out = new Progs();
    for (const i of ix) out.push(this.start[i]!, this.stop[i]!, this.title[i]!, this.desc[i]!);
    return out;
  }
}

/** Places sorted by start, then by arrival (an explicit tie-break: Array#sort is not stable before Chromium 70). */
const byStart = (p: Progs): number[] => p.start.map((_s, i) => i).sort((a, b) => p.start[a]! - p.start[b]! || a - b);

const LIMITS = { programmes: 500_000, perChannel: 1200, title: 300, desc: 1000, depth: 32 };
const FILLERS = new Set(['epg non disponibile', 'no information', 'nessuna informazione', 'no programme information']);

/** 'YYYYMMDDhhmmss +hhmm' → epoch seconds (no offset = UTC), or NaN. Independent of the device's time zone. */
export function parseXmltvTime(s: string | undefined): number {
  const m = s ? /^\s*(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?\s*(?:([+-])(\d{2}):?(\d{2}))?/.exec(s) : null;
  if (!m) return NaN;
  const [y, mo, d, h, mi, se] = [m[1], m[2], m[3], m[4], m[5], m[6]].map((v) => Number(v || 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59 || se > 60) return NaN;
  const off = m[7] ? (Number(m[8]) * 60 + Number(m[9])) * (m[7] === '-' ? -1 : 1) : 0;
  return Date.UTC(y, mo - 1, d, h, mi, se) / 1000 - off * 60;
}

/** Gunzip as a Body transform. */
async function gunzip(src: Body): Promise<Body> {
  if (typeof DecompressionStream === 'function') {
    try {
      const ds = new DecompressionStream('gzip');
      const w = ds.writable.getWriter();
      const r = ds.readable.getReader();
      (async () => {
        for (let c = await src.read(); c; c = await src.read()) await w.write(c as Uint8Array<ArrayBuffer>);
        await w.close();
      })().then(undefined, (e) => {
        w.abort(e).then(undefined, () => undefined);
      });
      return {
        read: () => r.read().then((x) => (x.done ? undefined : x.value)),
        cancel: () => {
          src.cancel();
          r.cancel().then(undefined, () => undefined);
        },
      };
    } catch (_e) {
      /* the engine has no gzip: fflate below */
    }
  }
  const { Gunzip } = await import('fflate');
  const q: Uint8Array[] = [];
  const g = new Gunzip((chunk) => {
    if (chunk.length) q.push(chunk);
  });
  let done = false;
  return {
    async read() {
      while (!q.length && !done) {
        const c = await src.read();
        if (c) g.push(c);
        else {
          done = true;
          g.push(new Uint8Array(0), true);
        }
      }
      return q.shift();
    },
    cancel: () => src.cancel(),
  };
}

/**
 * Keeps at most `perChannel` programmes, the ones around `now`: a third of them from the past (for catch-up), the rest
 * from now on. A file lists a channel in any order, so the oldest are not always the first.
 */
function trim(list: Progs, now: number): Progs {
  const cap = LIMITS.perChannel;
  if (list.length <= cap) return list;
  const ix = byStart(list);
  let k = 0;
  while (k < ix.length && list.start[ix[k]!]! <= now) k++;
  const from = Math.max(0, Math.min(k - Math.floor(cap / 3), ix.length - cap));
  return list.pick(ix.slice(from, from + cap));
}

/** Reads until `min` bytes are there; the returned Body replays them first. */
async function peek(body: Body, min: number): Promise<{ head: Uint8Array; body: Body }> {
  const parts: Uint8Array[] = [];
  let n = 0;
  for (let c: Uint8Array | undefined; n < min && (c = await body.read());) {
    parts.push(c);
    n += c.length;
  }
  const head = concat(parts, n);
  let replayed = false;
  return {
    head,
    body: {
      read: () => (replayed || !n ? body.read() : ((replayed = true), Promise.resolve(head))),
      cancel: () => body.cancel(),
    },
  };
}

/** UTF-16 BOM or the XML declaration's encoding; UTF-8 otherwise. */
function decoderFor(b: Uint8Array): TextDecoder {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le');
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be');
  let head = '';
  for (let i = 0; i < b.length && i < 256; i++) head += String.fromCharCode(b[i]!);
  const m = /<\?xml[^>]*?encoding\s*=\s*["']([A-Za-z0-9._:-]+)["']/.exec(head);
  if (m && m[1] && !/^utf-?8$/i.test(m[1])) {
    try {
      return new TextDecoder(m[1]);
    } catch (_e) {
      /* unknown label: UTF-8 */
    }
  }
  return new TextDecoder('utf-8');
}

/** What one XMLTV body held: whether a cap stopped it, characters read, a <tv> root seen, programmes in all, those of
 *  owned channels (in their window or not), those kept. */
export interface Parsed {
  capped: boolean;
  chars: number;
  tv: boolean;
  all: number;
  mine: number;
  kept: number;
}

/**
 * Parses one XMLTV body into `into` (programmes per owned channel id, lowercased, not yet deduped). `owned` maps each
 * channel to the start of its window, which ends at `to`. `texts` holds one copy of each title and description (shared
 * by the bodies of one guide). `onCount` hears the programmes kept so far.
 */
export async function parseXmltv(
  raw: Body,
  owned: ReadonlyMap<string, number>,
  now: number,
  to: number,
  into: Map<string, Progs>,
  signal: AbortSignal,
  texts: Map<string, string> = new Map(),
  onCount?: (kept: number) => void,
): Promise<Parsed> {
  const once = (v: string): string => {
    const t = texts.get(v);
    if (t !== undefined) return t;
    const o = own(v);
    texts.set(o, o);
    return o;
  };
  let { head, body } = await peek(raw, 2);
  // Inflated chunks are several times the network's: bounded again.
  if (head[0] === 0x1f && head[1] === 0x8b) body = bounded(await gunzip(body));
  ({ head, body } = await peek(body, 256));
  const dec = decoderFor(head);
  let from = 0,
    total = 0,
    all = 0,
    mine = 0,
    chars = 0,
    tv = false,
    depth = 0,
    capped = false,
    stop = false;
  /** 0 outside, 1 kept programme, 2 skipped programme. */
  let mode = 0;
  let field: '' | 'title' | 'desc' = '',
    text = '';
  let ch = '',
    start = 0,
    end = 0,
    title: string | undefined,
    desc: string | undefined;

  const parser = new Parser(
    {
      onopentag(name, a) {
        if (stop) return;
        if (++depth > LIMITS.depth) {
          stop = capped = true;
          return;
        }
        if (name === 'tv') tv = true;
        else if (mode === 0 && name === 'programme') {
          ch = (a.channel || '').trim().toLowerCase();
          const f = owned.get(ch);
          all++;
          if (f !== undefined) mine++;
          start = parseXmltvTime(a.start);
          end = a.stop ? parseXmltvTime(a.stop) : 0;
          mode = f !== undefined && start === start && end === end && start < to ? 1 : 2;
          from = f || 0;
          title = desc = undefined;
        } else if (
          mode === 1 &&
          ((name === 'title' && title === undefined) || (name === 'desc' && desc === undefined))
        ) {
          field = name;
          text = '';
        }
      },
      ontext(t) {
        if (field && text.length < LIMITS.desc) text += t;
      },
      onclosetag(name) {
        if (stop) return;
        depth--;
        if (field && name === field) {
          const v = text.trim();
          if (field === 'title') title = once(v.slice(0, LIMITS.title));
          else desc = once(v.slice(0, LIMITS.desc));
          field = '';
        } else if (name === 'programme' && mode) {
          if (mode === 1 && title && (!end || end > from) && (!end || end > start)) {
            let list = into.get(ch);
            if (!list) into.set(own(ch), (list = new Progs()));
            list.push(start, end, title, desc || '');
            if (list.length >= 2 * LIMITS.perChannel) into.set(ch, trim(list, now));
            if (++total >= LIMITS.programmes) stop = capped = true;
            if (onCount) onCount(total);
          }
          mode = 0;
        }
      },
    },
    { xmlMode: true, decodeEntities: true },
  );

  await eachText(
    body,
    signal,
    (t) => {
      chars += t.length;
      parser.write(t);
      return !stop;
    },
    dec,
  );
  if (!stop) parser.end();
  return { capped, chars, tv, all, mine, kept: total };
}

/** Why one guide link gave nothing: its answer, or what it threw. */
function failure(e: unknown): GuideError {
  if (!(e instanceof SourceError)) return 'format';
  if (isTimeout(e)) return 'timeout';
  if (e.reason === 'blocked-here') return 'blocked';
  return e.reason === 'auth' ? 'refused' : 'unreachable';
}
const statusFailure = (status: number): GuideError =>
  status === 404 || status === 410 ? 'not-found' : status === 401 || status === 403 ? 'refused' : 'unreachable';
/** Why a body that parsed gave no programme for these channels; undefined when it gave some. */
function emptiness(p: Parsed): GuideError | undefined {
  if (p.kept) return undefined;
  if (!p.tv && !p.all) return p.chars ? 'format' : 'empty';
  return !p.all ? 'empty' : !p.mine ? 'unmatched' : 'old';
}

/** A guide built by ingestGuide: the data and its text pages, the channels with programmes, the day most of them
 *  reach. Else why there is none. */
type Ingested = { guide: GuideData; texts: TextPage[]; matched: number; until: number } | { error: GuideError };

/** Guides whose times are a little off, or two guides together, have a programme start before the last one ends: up to
 *  this long (s) is no more than that. */
const SMALL_OVERLAP = 300;

/** Sorted, without duplicates, same-title overlaps, fillers or programmes that end before `from`. Of two titles that
 *  overlap, the first is kept, or both when it is only at the edge: the first then ends where the second starts. A
 *  missing stop becomes the next start. */
export function dedupe(list: Progs, from: number): Progs {
  const ix = byStart(list),
    out = new Progs();
  for (let k = 0; k < ix.length; k++) {
    const i = ix[k]!,
      start = list.start[i]!,
      title = list.title[i]!;
    let stop = list.stop[i]!;
    for (let j = k + 1; !stop && j < ix.length; j++) if (list.start[ix[j]!]! > start) stop = list.start[ix[j]!]!;
    if (stop <= start || stop <= from || FILLERS.has(title.toLowerCase())) continue;
    const last = out.length - 1;
    if (last >= 0 && start < out.stop[last]!) {
      if (title === out.title[last]) {
        if (!out.desc[last]) out.desc[last] = list.desc[i]!;
        continue;
      }
      const edge = stop > out.stop[last]! && start > out.start[last]! && out.stop[last]! - start <= SMALL_OVERLAP;
      if (!edge) continue;
      out.stop[last] = start;
    }
    out.push(start, stop, title, list.desc[i]!);
  }
  return out;
}

/** Downloads every URL in turn and builds the guide for the channels and its text pages; when nothing usable arrived,
 *  why (the first link's reason). Never puts a link in what it returns. */
export async function ingestGuide(
  urls: string[],
  live: GuideChannels,
  o: { signal: AbortSignal; scope?: string; now?: number; meter?: Meter },
): Promise<Ingested> {
  const now = o.now ?? Math.floor(Date.now() / 1000);
  // Each guide channel from its own catch-up start (at most 7 days back), else 6 hours back.
  const owned = new Map<string, number>();
  const tick = pacer(o.signal);
  for (let i = 0; i < live.ids.length; i++) {
    if (!(i & 1023)) await tick();
    const epg = live.epg[i]!,
      days = live.days[i]!;
    const from = now - (days ? Math.min(days, 7) * 86400 : 6 * 3600);
    owned.set(epg, Math.min(from, owned.get(epg) ?? from));
  }
  if (!owned.size) return { error: 'unmatched' };
  const to = now + 4 * 86400;
  const into = new Map<string, Progs>(),
    seen = new Map<string, string>();
  const m = o.meter;
  // Programmes kept by the guides before this one.
  let kept = 0;
  let error: GuideError | undefined;
  for (let i = 0; i < urls.length; i++) {
    try {
      if (m) m.part(i, urls.length);
      const res = await get(urls[i]!, {
        signal: o.signal,
        scope: o.scope,
        timeout: 30_000,
        onBytes: m ? (n, size) => m.bytes(n, size) : undefined,
      });
      if (!res.ok) {
        error = error ?? statusFailure(res.status);
        continue;
      }
      const before = kept;
      const count = m ? (n: number): void => m.count((kept = before + n)) : undefined;
      const p = await parseXmltv(res.body, owned, now, to, into, o.signal, seen, count);
      error = error ?? emptiness(p);
      if (p.capped) break;
    } catch (e) {
      if (isAbort(e) || o.signal.aborted) throw abortError();
      error = error ?? failure(e);
    }
  }
  seen.clear();
  if (!into.size) return { error: error ?? 'empty' };
  const texts = new TextPages(Date.now());
  const data: GuideData = { v: 2, ids: [], blocks: [], shifts: [], s: texts.stamp, tp: texts.starts, b: [] };
  const blockOf = new Map<string, number>();
  /** Each block's last end, and the channels that have one with programmes. */
  const ends: number[] = [];
  let matched = 0;
  for (let i = 0; i < live.ids.length; i++) {
    // A list of 300k channels takes long even when they share a few blocks.
    if (!(i & 1023)) await tick();
    const epg = live.epg[i]!;
    let b = blockOf.get(epg);
    if (b === undefined) {
      const list = into.get(epg);
      if (!list) continue;
      // Each channel's programmes leave memory as their block is made.
      into.delete(epg);
      const kept = dedupe(trim(list, now), owned.get(epg)!);
      b = data.b.length;
      blockOf.set(epg, b);
      if (kept.length) ends.push(kept.stop[kept.length - 1]!);
      data.b.push([kept.start, kept.stop, kept.title]);
      for (const d of kept.desc) texts.add(d);
      await tick();
    }
    data.ids.push(live.ids[i]!);
    data.blocks.push(b);
    data.shifts.push(live.shift[i]! * 60);
    if (data.b[b]![0].length) matched++;
  }
  if (!matched) return { error: error ?? 'old' };
  // The day most guide channels reach: one channel with a longer guide does not speak for the rest.
  ends.sort((a, z) => a - z);
  return { guide: data, texts: texts.done(), matched, until: ends[ends.length >> 1]! };
}
