// Streaming XMLTV ingest: bytes → gzip sniff (native DecompressionStream, else fflate) → charset → SAX (htmlparser2) →
// only programmes of owned channels inside their window → per-channel trim and dedupe → compact GuideData. Unowned
// programmes are skipped while parsing, so memory stays bounded on 100 MB guides. Loaded only during a sync.
import { Parser } from 'htmlparser2';
import { bounded, get } from '../core/http';
import type { Body } from '../core/http';
import type { LiveRow } from '../core/library';
import { abortError, isAbort, pacer } from '../core/util';
import { TextPages } from './guide';
import type { GuideData, TextPage } from './guide';

export interface Prog {
  start: number;
  stop: number;
  title: string;
  desc: string;
  i: number;
}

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
export function trim(list: Prog[], now: number): Prog[] {
  const cap = LIMITS.perChannel;
  if (list.length <= cap) return list;
  // Explicit tie-break: Array#sort is not stable before Chromium 70.
  list.sort((a, b) => a.start - b.start || a.i - b.i);
  let k = 0;
  while (k < list.length && list[k]!.start <= now) k++;
  const from = Math.max(0, Math.min(k - Math.floor(cap / 3), list.length - cap));
  return list.slice(from, from + cap);
}

/** Reads until `min` bytes are there; the returned Body replays them first. */
async function peek(body: Body, min: number): Promise<{ head: Uint8Array; body: Body }> {
  const parts: Uint8Array[] = [];
  let n = 0;
  for (let c: Uint8Array | undefined; n < min && (c = await body.read());) {
    parts.push(c);
    n += c.length;
  }
  const head = new Uint8Array(n);
  let off = 0;
  for (const p of parts) {
    head.set(p, off);
    off += p.length;
  }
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

/**
 * Parses one XMLTV body into `into` (programmes per owned channel id, lowercased, not yet deduped). `owned` maps each
 * channel to the start of its window, which ends at `to`. Returns true when a cap stopped it.
 */
export async function parseXmltv(
  raw: Body,
  owned: ReadonlyMap<string, number>,
  now: number,
  to: number,
  into: Map<string, Prog[]>,
  signal: AbortSignal,
): Promise<boolean> {
  let { head, body } = await peek(raw, 2);
  // Inflated chunks are several times the network's: bounded again.
  if (head[0] === 0x1f && head[1] === 0x8b) body = bounded(await gunzip(body));
  ({ head, body } = await peek(body, 256));
  const dec = decoderFor(head);
  let from = 0,
    total = 0,
    depth = 0,
    capped = false,
    stop = false,
    seq = 0;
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
        if (mode === 0 && name === 'programme') {
          ch = (a.channel || '').trim().toLowerCase();
          const f = owned.get(ch);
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
          if (field === 'title') title = v.slice(0, LIMITS.title);
          else desc = v.slice(0, LIMITS.desc);
          field = '';
        } else if (name === 'programme' && mode) {
          if (mode === 1 && title && (!end || end > from) && (!end || end > start)) {
            let list = into.get(ch);
            if (!list) into.set(ch, (list = []));
            list.push({ start, stop: end, title, desc: desc || '', i: seq++ });
            if (list.length >= 2 * LIMITS.perChannel) into.set(ch, trim(list, now));
            if (++total >= LIMITS.programmes) stop = capped = true;
          }
          mode = 0;
        }
      },
    },
    { xmlMode: true, decodeEntities: true },
  );

  const tick = pacer(signal);
  try {
    for (let c = await body.read(); c && !stop; c = await body.read()) {
      parser.write(dec.decode(c, { stream: true }));
      await tick();
    }
    if (stop) body.cancel();
    else parser.end();
  } catch (e) {
    body.cancel();
    throw e;
  }
  return capped;
}

/** Sorted, without duplicates, same-title overlaps, fillers or programmes that end before `from`. Different-title
 *  overlaps keep the first. A missing stop becomes the next start. */
export function dedupe(list: Prog[], from: number): Prog[] {
  // Explicit tie-break: Array#sort is not stable before Chromium 70.
  list.sort((a, b) => a.start - b.start || a.i - b.i);
  const out: Prog[] = [];
  for (let k = 0; k < list.length; k++) {
    const p = list[k]!;
    let stop = p.stop;
    for (let j = k + 1; !stop && j < list.length; j++) if (list[j]!.start > p.start) stop = list[j]!.start;
    if (stop <= p.start || stop <= from || FILLERS.has(p.title.toLowerCase())) continue;
    const last = out[out.length - 1];
    if (last && p.start < last.stop) {
      if (p.title === last.title && !last.desc) last.desc = p.desc;
      continue;
    }
    out.push({ start: p.start, stop, title: p.title, desc: p.desc, i: p.i });
  }
  return out;
}

/** Downloads every URL in turn and builds the guide for `live` and its text pages. Undefined when nothing usable
 *  arrived. */
export async function ingestGuide(
  urls: string[],
  live: LiveRow[],
  o: { signal: AbortSignal; scope?: string; now?: number },
): Promise<{ guide: GuideData; texts: TextPage[] } | undefined> {
  const now = o.now ?? Math.floor(Date.now() / 1000);
  // Each guide channel from its own catch-up start (at most 7 days back), else 6 hours back.
  const owned = new Map<string, number>();
  const tick = pacer(o.signal);
  for (let i = 0; i < live.length; i++) {
    if (!(i & 1023)) await tick();
    const r = live[i]!;
    if (!r.epg) continue;
    const from = now - (r.catchupDays ? Math.min(r.catchupDays, 7) * 86400 : 6 * 3600);
    owned.set(r.epg, Math.min(from, owned.get(r.epg) ?? from));
  }
  if (!owned.size) return undefined;
  const to = now + 4 * 86400;
  const into = new Map<string, Prog[]>();
  for (const url of urls) {
    try {
      const res = await get(url, { signal: o.signal, scope: o.scope, timeout: 30_000 });
      if (!res.ok) continue;
      if (await parseXmltv(res.body, owned, now, to, into, o.signal)) break;
    } catch (e) {
      if (isAbort(e) || o.signal.aborted) throw abortError();
    }
  }
  if (!into.size) return undefined;
  const texts = new TextPages(Date.now());
  const data: GuideData = { v: 2, ids: [], blocks: [], shifts: [], s: texts.stamp, tp: texts.starts, b: [] };
  const blockOf = new Map<string, number>();
  for (let i = 0; i < live.length; i++) {
    // A list of 300k channels takes long even when they share a few blocks.
    if (!(i & 1023)) await tick();
    const r = live[i]!;
    const list = r.epg ? into.get(r.epg) : undefined;
    if (!r.epg || !list) continue;
    let b = blockOf.get(r.epg);
    if (b === undefined) {
      const kept = dedupe(trim(list, now), owned.get(r.epg)!);
      b = data.b.length;
      blockOf.set(r.epg, b);
      data.b.push([kept.map((p) => p.start), kept.map((p) => p.stop), kept.map((p) => p.title)]);
      for (const p of kept) texts.add(p.desc);
      await tick();
    }
    data.ids.push(r.id);
    data.blocks.push(b);
    data.shifts.push((r.shift || 0) * 60);
  }
  return { guide: data, texts: texts.done() };
}
