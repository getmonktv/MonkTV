// User-scale synthetic XMLTV from fixtures/iptv/gen.mjs (4,448 channels, 435 with programmes, ±24 h), the generated
// DST weeks, and chunk-boundary invariance. Everything is in memory; nothing comes from a real provider.
import { describe, expect, it } from 'vitest';
import type { EpgProgram } from '@monktv/source-core';
import { ingestXmltv } from '../src/index';
import { fflateGunzip, nativeGunzip } from '../src/gunzip';
import type { GunzipLike } from '../src/index';
import { collector, enc, gz, reader, split } from './helpers';
// @ts-ignore -- plain ESM module without types
import { generate } from '../../../fixtures/iptv/gen.mjs';
// @ts-ignore -- plain ESM module without types
import { channelTable, programmes as genProgrammes, FILLER } from '../../../fixtures/iptv/lib/epg.mjs';

const fx = generate({ seed: 1, scale: 'user' });
const cat = fx.catalog;
const xml = enc.encode([...fx.xmltv()].join(''));
const xmlGz = gz(xml);
const window: [number, number] = [cat.anchor + cat.S.epgFrom * 86400, cat.anchor + cat.S.epgTo * 86400];
const table = channelTable(cat);
const allIds = new Set<string>();
for (let x = 0; x < table.count; x++) allIds.add(table.id(x).trim().toLowerCase());
const live = JSON.parse([...fx.files.find((f: { path: string }) => f.path === 'player_api/get_live_streams.json').chunks()].join('')) as { epg_channel_id?: string | null }[];
const liveIds = new Set(live.map((r) => r.epg_channel_id).filter((v): v is string => !!v));

const ingest = async (chunks: Uint8Array[], owned: ReadonlySet<string>, gunzip?: GunzipLike) => {
  const sink = collector();
  const res = await ingestXmltv(reader(chunks), sink, { owned, window, ...(gunzip ? { gunzip: () => Promise.resolve(gunzip) } : {}) });
  return { res, sink };
};

function checkInvariants(rows: readonly EpgProgram[]): void {
  const last = new Map<string, EpgProgram>();
  for (const p of rows) {
    expect(p.stop).toBeGreaterThan(p.start);
    expect(p.title).not.toBe(FILLER);
    const prev = last.get(p.ch);
    if (prev) expect(p.start).toBeGreaterThanOrEqual(prev.stop);
    last.set(p.ch, p);
  }
}

describe('user-scale fixture', () => {
  const counts = fx.counts().xmltv;

  it.each([
    ['plain', () => [xml], undefined],
    ['gz fflate', () => split(xmlGz, 65536), fflateGunzip()],
    ['gz native', () => split(xmlGz, 65536), nativeGunzip()],
  ] as const)('%s: all ids owned → 435 channels with programmes, deduped', async (_n, chunks, g) => {
    const { res, sink } = await ingest(chunks(), allIds, g);
    expect(res.channels).toBe(4448);
    expect(sink.chans.length).toBe(4448);
    const withProg = new Set(sink.rows.map((p) => p.ch));
    expect(withProg.size).toBe(counts.withProg);
    expect(withProg.size).toBe(435);
    expect(res.capped).toBe(false);
    expect(res.programmes + res.dropped).toBe(counts.programmes);
    expect(Math.max(...sink.batches)).toBeLessThanOrEqual(1000);
    checkInvariants(sink.rows);
    // Every delivered programme is one the generator wrote (times and title), never a merged invention.
    const gen = new Map<string, Set<string>>();
    for (let x = 0; x < table.count; x++) {
      if (!table.hasProg(x)) continue;
      const s = new Set<string>();
      for (const p of genProgrammes(cat, x, window[0], window[1])) s.add(`${p.start}|${p.stop}|${p.title}`);
      gen.set(table.id(x).trim().toLowerCase(), s);
    }
    for (const p of sink.rows) expect(gen.get(p.ch)?.has(`${p.start}|${p.stop}|${p.title}`)).toBe(true);
    // Originals minus fillers is what a perfect pass keeps; boundary cases (a different-title copy that starts exactly
    // where the next programme starts wins keep-first) may differ by a few rows.
    const originals = counts.programmes - counts.fillers - countDefects();
    expect(Math.abs(res.programmes - originals)).toBeLessThan(originals * 0.01);
  });

  it('owned filter = the live epg ids: 356 channels with programmes, the rest skipped while parsing', async () => {
    const { res, sink } = await ingest([xml], liveIds);
    const withProg = new Set(sink.rows.map((p) => p.ch));
    expect(withProg.size).toBe(cat.S.apiEpgWithProg);
    for (const ch of withProg) expect([...liveIds].some((id) => id.trim().toLowerCase() === ch)).toBe(true);
    expect(res.programmes).toBeGreaterThan(15_000);
  });
});

function countDefects(): number {
  let n = 0;
  for (let x = 0; x < table.count; x++) {
    if (!table.hasProg(x)) continue;
    for (const p of genProgrammes(cat, x, window[0], window[1])) if (p.dup) n++;
  }
  return n;
}

describe('generated DST weeks (Europe/Rome offsets in the document)', () => {
  it.each(['xmltv/xmltv-dst-oct.xml', 'xmltv/xmltv-dst-mar.xml'])('%s: UTC times equal the generator epochs', async (path) => {
    const f = fx.files.find((x: { path: string }) => x.path === path);
    const bytes = enc.encode([...f.chunks()].join(''));
    const isOct = path.includes('oct');
    const anchor = isOct ? Date.UTC(2026, 9, 25, 1) / 1000 : Date.UTC(2027, 2, 28, 1) / 1000;
    const small = generate({ seed: 1, scale: 'small', anchor }).catalog;
    const t = channelTable(small);
    const ids = [0, 1, 2].map((x) => t.id(x).trim().toLowerCase());
    const sink = collector();
    await ingestXmltv(reader([bytes]), sink, { owned: new Set(ids), window: [0, 2 ** 31] });
    expect(sink.rows.length).toBeGreaterThan(300);
    checkInvariants(sink.rows);
    const want = new Set<string>();
    for (const x of [0, 1, 2]) for (const p of genProgrammes(small, x, anchor - 3 * 86400, anchor + 4 * 86400)) want.add(`${t.id(x).trim().toLowerCase()}|${p.start}|${p.stop}`);
    for (const p of sink.rows) expect(want.has(`${p.ch}|${p.start}|${p.stop}`)).toBe(true);
    // The week crosses the transition: programmes on both sides of it.
    expect(sink.rows.some((p) => p.start < anchor)).toBe(true);
    expect(sink.rows.some((p) => p.start > anchor)).toBe(true);
  });
});

describe('chunk boundaries', () => {
  // ~20 kB sample: two generated channels plus a block with raw multibyte UTF-8 (2, 3 and 4 byte sequences).
  const small = generate({ seed: 1, scale: 'small' });
  const st = channelTable(small.catalog);
  const base = [...small.xmltv({ channels: [0] })].join('');
  const mb = '  <programme start="20300101000000 +0100" stop="20300101010000 +0100" channel="' + st.id(0) + '">\n' +
    '    <title>Caffè “Notte” 🇮🇹 日本 Ωmega</title>\n    <desc>àèìòù ß ø € 😀 — fine</desc>\n  </programme>\n';
  const text = base.replace('</tv>', `${mb}</tv>`);
  const bytes = enc.encode(text);
  const owned = new Set([st.id(0).trim().toLowerCase()]);
  const opts = { owned, window: [0, 2 ** 31] as [number, number] };
  const once = async (chunks: Uint8Array[], gunzip?: GunzipLike) => {
    const sink = collector();
    const res = await ingestXmltv(reader(chunks), sink, gunzip ? { ...opts, gunzip: () => Promise.resolve(gunzip) } : opts);
    return { res, chans: sink.chans, rows: sink.rows };
  };

  it('sample is ~20 kB with multibyte characters', () => {
    expect(bytes.length).toBeGreaterThan(15_000);
    expect(bytes.length).toBeLessThan(30_000);
    expect(bytes.length).toBeGreaterThan(text.length);
  });

  it('split at every 97th byte → identical output (plain, gz fflate, gz native)', async () => {
    const ref = await once([bytes]);
    expect(ref.rows.some((p) => p.title === 'Caffè “Notte” 🇮🇹 日本 Ωmega' && p.desc === 'àèìòù ß ø € 😀 — fine')).toBe(true);
    expect(await once(split(bytes, 97))).toEqual(ref);
    const z = gz(bytes);
    expect(await once(split(z, 97), fflateGunzip())).toEqual(ref);
    expect(await once(split(z, 97), nativeGunzip())).toEqual(ref);
  });

  it('split inside every multibyte sequence → identical output', async () => {
    const ref = await once([bytes]);
    const start = enc.encode(text.slice(0, text.indexOf(mb))).length;
    let cuts = 0;
    for (let p = start; p < bytes.length; p++) {
      if (((bytes[p] as number) & 0xc0) !== 0x80) continue; // continuation byte: the cut lands inside a character
      cuts++;
      expect(await once([bytes.subarray(0, p), bytes.subarray(p)])).toEqual(ref);
    }
    expect(cuts).toBeGreaterThanOrEqual(30);
  });

  it('one byte per chunk → identical output', async () => {
    const ref = await once([bytes]);
    expect(await once(split(bytes, 1))).toEqual(ref);
  });
});
