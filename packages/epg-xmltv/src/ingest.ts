// Streaming XMLTV ingest (DESIGN §2.5, §5.6): bytes → (gzip sniff → gunzip) → TextDecoder(stream) → SAX → owned
// filter while parsing → per-channel dedupe → sink batches of ≤ 1,000. Memory stays bounded: unowned programmes are
// skipped without buffering their text, and owned ones are buffered per channel only until ~4k are pending.
import type { ByteChunk, ByteReaderLike, EpgProgram } from '@monktv/source-core';
import { createSax } from './sax';
import { parseXmltvTime } from './time';
import { DEFAULT_FILLERS, dedupeChannel, type Prog } from './dedupe';
import type { ChannelNameMatch, EpgSink, IngestXmltvOptions, IngestXmltvResult, XmltvLimits } from './types';

export const XMLTV_LIMITS: Readonly<XmltvLimits> = { channels: 100_000, programmes: 2_000_000, fieldBytes: 65_536, depth: 32, perChannel: 400 };
const BATCH = 1000;
const FLUSH_AT = 4096;
const MAX_NAMES = 8;

const norm = (id: string | undefined): string => (id ? id.trim().toLowerCase() : '');

/** Reads until `min` bytes (or the end) are buffered; `reader` replays them, then reads on from `body`. */
async function sniff(body: ByteReaderLike, min: number): Promise<{ bytes: Uint8Array; reader: ByteReaderLike }> {
  const head: Uint8Array[] = [];
  let n = 0, done = false;
  while (n < min) {
    const r = await body.read();
    if (r.done) { done = true; break; }
    if (r.value && r.value.length) { head.push(r.value); n += r.value.length; }
  }
  let bytes = head[0] || new Uint8Array(0);
  if (head.length > 1 && bytes.length < min) {
    bytes = new Uint8Array(n);
    let o = 0;
    for (const c of head) { bytes.set(c, o); o += c.length; }
  }
  const reader: ByteReaderLike = {
    read: (): Promise<ByteChunk> => {
      const v = head.shift();
      if (v) return Promise.resolve({ done: false, value: v });
      return done ? Promise.resolve({ done: true, value: undefined }) : body.read();
    },
    cancel: (r?: unknown) => body.cancel(r),
  };
  return { bytes, reader };
}

/** UTF-16 BOM or the XML declaration's encoding; UTF-8 otherwise (TextDecoder strips a UTF-8 BOM). */
function decoderFor(b: Uint8Array): TextDecoder {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le');
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be');
  let head = '';
  for (let i = 0; i < b.length && i < 256; i++) head += String.fromCharCode(b[i] as number);
  const m = /^(?:\xef\xbb\xbf)?\s*<\?xml[^>]*?encoding\s*=\s*["']([A-Za-z0-9._:-]+)["']/.exec(head);
  if (m && m[1] && !/^utf-?8$/i.test(m[1])) {
    try { return new TextDecoder(m[1]); } catch { /* unknown label: UTF-8 */ }
  }
  return new TextDecoder('utf-8');
}

export async function ingestXmltv(body: ByteReaderLike, sink: EpgSink, o: IngestXmltvOptions): Promise<IngestXmltvResult> {
  const L: XmltvLimits = Object.assign({}, XMLTV_LIMITS, o.limits);
  const [w0, w1] = o.window;
  const own = new Set<string>();
  o.owned.forEach((id) => own.add(norm(id)));
  const fillers = new Set<string>();
  for (const f of o.fillers || DEFAULT_FILLERS) fillers.add(f.trim().toLowerCase());
  const shifts = new Map<string, number>();

  // ── byte source: gzip sniff, then charset ──
  let { bytes, reader } = await sniff(body, 2);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (!o.gunzip) { await body.cancel(); throw new Error('XMLTV body is gzip but no gunzip option was given'); }
    reader = (await o.gunzip())(reader);
  }
  try { ({ bytes, reader } = await sniff(reader, 256)); } catch (e) { try { await reader.cancel(e); } catch { /* ignore */ } throw e; }
  const dec = decoderFor(bytes);

  // ── state ──
  let channels = 0, accepted = 0, delivered = 0, dropped = 0, capped = false, stop = false, ending = false;
  let depth = 0, mode = 0 /* 0 none, 1 channel, 2 kept programme, 3 skipped programme */;
  let field: '' | 'title' | 'desc' | 'display-name' = '', text = '';
  let chId = '', chNames: string[] = [], chIcon: string | undefined;
  let pCh = '', pStart = 0, pStop = 0, pTitle: string | undefined, pDesc: string | undefined;
  let seq = 0, buffered = 0, lastCh = '';
  const extra = new Set<string>();
  const perCh = new Map<string, number>();
  const open = new Map<string, Prog[]>();
  const tails = new Map<string, EpgProgram>();
  let out: EpgProgram[] = [];

  const halt = (): void => { stop = true; capped = true; };
  const cut = (s: string): string => (s.length > L.fieldBytes ? (capped = true, s.slice(0, L.fieldBytes)) : s);
  const finalize = (ch: string, buf: Prog[]): void => {
    const r = dedupeChannel(ch, buf, tails.get(ch), fillers, w0);
    dropped += r.removed;
    buffered -= buf.length;
    for (const p of r.kept) out.push(p);
    if (r.tail) tails.set(ch, r.tail);
  };
  const finalizeAll = (except?: string): void => {
    open.forEach((buf, ch) => { if (ch !== except) { finalize(ch, buf); open.delete(ch); } });
  };

  const acceptProgramme = (): void => {
    if (!pTitle || (pStop && (pStop <= w0 || pStop <= pStart)) || pStart >= w1) { dropped++; return; }
    const n = perCh.get(pCh) || 0;
    if (n >= L.perChannel) { dropped++; capped = true; return; }
    if (accepted >= L.programmes) { halt(); return; }
    perCh.set(pCh, n + 1);
    accepted++;
    let buf = open.get(pCh);
    if (!buf) open.set(pCh, (buf = []));
    buf.push({ start: pStart, stop: pStop, title: pTitle, desc: pDesc, i: seq++ });
    buffered++;
    if (pCh !== lastCh) {
      if (buffered >= FLUSH_AT) finalizeAll(pCh);
      lastCh = pCh;
    }
  };

  const sax = createSax({
    onopentag(name, a) {
      if (stop) return;
      if (++depth > L.depth) { halt(); return; }
      if (mode === 0) {
        if (name === 'programme') {
          const ch = norm(a.channel);
          if (!own.has(ch) && !extra.has(ch)) { mode = 3; return; }
          const s = parseXmltvTime(a.start);
          const e = a.stop ? parseXmltvTime(a.stop) : 0;
          if (s !== s || e !== e) { mode = 3; dropped++; return; }
          let sh = shifts.get(ch);
          if (sh === undefined) { sh = o.shift ? o.shift(ch) * 60 || 0 : 0; shifts.set(ch, sh); }
          mode = 2; pCh = ch; pStart = s + sh; pStop = e ? e + sh : 0; pTitle = undefined; pDesc = undefined;
        } else if (name === 'channel') {
          mode = 1; chId = norm(a.id); chNames = []; chIcon = undefined;
        }
      } else if (mode === 2) {
        if (name === 'title' && pTitle === undefined) { field = name; text = ''; }
        else if (name === 'desc' && pDesc === undefined) { field = name; text = ''; }
      } else if (mode === 1) {
        if (name === 'display-name') { field = name; text = ''; }
        else if (name === 'icon' && chIcon === undefined && a.src) chIcon = cut(a.src.trim());
      }
    },
    ontext(t) {
      if (field) text = cut(text + t);
    },
    onclosetag(name) {
      if (stop) return;
      depth--;
      if (field && name === field) {
        const v = text.trim();
        if (field === 'title') pTitle = v;
        else if (field === 'desc') pDesc = v || undefined;
        else if (v && chNames.length < MAX_NAMES) chNames.push(v);
        field = '';
        text = '';
      }
      if (name === 'programme' && mode >= 2) {
        if (mode === 2 && !ending) acceptProgramme();
        mode = 0;
      } else if (name === 'channel' && mode === 1) {
        mode = 0;
        if (ending || !chId) return;
        if (++channels > L.channels) { channels--; halt(); return; }
        let m: ChannelNameMatch | undefined;
        if (o.nameIndex && chNames.length && !own.has(chId)) {
          m = o.nameIndex.match(chNames);
          if (m && m.kind === 'auto') extra.add(chId);
        }
        sink.channel(chId, chNames, chIcon, m);
      }
    },
  });

  const drain = async (all: boolean): Promise<void> => {
    let i = 0;
    for (; out.length - i >= BATCH || (all && i < out.length); i += BATCH) {
      const batch = out.slice(i, i + BATCH);
      delivered += batch.length;
      await sink.programmes(batch);
    }
    if (i) out = out.slice(Math.min(i, out.length));
  };

  try {
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      if (r.value && r.value.length) sax.write(dec.decode(r.value, { stream: true }));
      if (stop) { try { await reader.cancel(); } catch { /* already closed */ } break; }
      await drain(false);
    }
    if (!stop) {
      const rest = dec.decode();
      if (rest) sax.write(rest);
      ending = true;
      sax.end();
    }
    finalizeAll();
    await drain(true);
  } catch (e) {
    try { await reader.cancel(e); } catch { /* ignore */ }
    throw e;
  }
  return { channels, programmes: delivered, dropped, capped };
}
