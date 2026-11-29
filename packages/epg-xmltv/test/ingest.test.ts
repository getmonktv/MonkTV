import { describe, expect, it } from 'vitest';
import { ingestXmltv, parseXmltvTime, buildNameIndex, XMLTV_LIMITS } from '../src/index';
import { fflateGunzip, nativeGunzip, pickGunzip } from '../src/gunzip';
import type { IngestXmltvOptions } from '../src/index';
import { collector, corpus, enc, gz, reader, split } from './helpers';

const ALL: [number, number] = [0, 2 ** 31];
const utc = (y: number, mo: number, d: number, h: number, mi = 0): number => Date.UTC(y, mo - 1, d, h, mi) / 1000;
const run = async (bytes: Uint8Array | Uint8Array[], o: Partial<IngestXmltvOptions> & { owned: ReadonlySet<string> }) => {
  const sink = collector();
  const res = await ingestXmltv(reader(Array.isArray(bytes) ? bytes : [bytes]), sink, { window: ALL, ...o });
  return { res, sink, rows: sink.rows.map((p) => [p.ch, p.start, p.stop, p.title, p.desc] as const) };
};
const doc = (body: string): Uint8Array => enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<tv>\n${body}\n</tv>\n`);
const prog = (ch: string, start: string, stop: string, title: string, extra = ''): string =>
  `<programme start="${start}" stop="${stop}" channel="${ch}"><title>${title}</title>${extra}</programme>`;

describe('parseXmltvTime', () => {
  it.each([
    ['20261128120000 +0100', utc(2026, 11, 28, 11)],
    ['20261128120000 +0000', utc(2026, 11, 28, 12)],
    ['20261128120000', utc(2026, 11, 28, 12)],
    ['20261128120000 -0500', utc(2026, 11, 28, 17)],
    ['20261128120000 +0530', utc(2026, 11, 28, 6, 30)],
    ['20261128120000 +01:00', utc(2026, 11, 28, 11)],
    ['20261128120000 Z', utc(2026, 11, 28, 12)],
    ['202611281200 +0100', utc(2026, 11, 28, 11)],
    ['2026112812 +0100', utc(2026, 11, 28, 11)],
    ['20261128', utc(2026, 11, 28, 0)],
    ['20240229235959 +0000', utc(2024, 2, 29, 23, 59) + 59],
    ['19991231230000 -0100', utc(2000, 1, 1, 0)],
  ])('%s', (s, want) => expect(parseXmltvTime(s)).toBe(want));
  it.each([[''], ['abc'], ['2026112'], ['20261328120000 +0100'], ['20261128120000 +01']])('rejects %j', (s) => {
    expect(parseXmltvTime(s)).toBeNaN();
  });
});

describe('corpus', () => {
  it('entities and CDATA are decoded; channel names keep entities decoded', async () => {
    const { rows, sink, res } = await run(corpus('entities-cdata.xml'), { owned: new Set(['ent.it']) });
    expect(sink.chans).toEqual([{ id: 'ent.it', names: ['Entità & Co'] }]);
    expect(rows).toEqual([
      ['ent.it', utc(2026, 11, 28, 11), utc(2026, 11, 28, 12), 'Gatti & Topi <Speciale> "Live" \'s', 'Una <b>descrizione</b> con & e <tag>'],
      ['ent.it', utc(2026, 11, 28, 12), utc(2026, 11, 28, 13), 'Caffè Insieme', 'Testo – con trattino'],
    ]);
    expect(res).toEqual({ channels: 1, programmes: 2, dropped: 0, capped: false });
  });

  it('BOM, DOCTYPE, multi-language names, self-closing icon, ids normalized, unowned skipped', async () => {
    const { rows, sink, res } = await run(corpus('multilang-doctype-bom.xml'), { owned: new Set(['ML.IT']) });
    expect(sink.chans).toEqual([{ id: 'ml.it', names: ['Lingue', 'Languages'], icon: 'http://localhost:4100/logos/a/ml.png' }]);
    expect(rows).toEqual([
      ['ml.it', utc(2026, 11, 28, 11), utc(2026, 11, 28, 12), 'Titolo', 'Descrizione'],
      ['ml.it', utc(2026, 11, 28, 12), utc(2026, 11, 28, 13), 'Id con spazio e maiuscole', undefined],
    ]);
    expect(res.programmes).toBe(2);
  });

  it('mixed offsets: +0000, none (UTC), minutes only, negative, missing stop (next start)', async () => {
    const { rows } = await run(corpus('offsets-mixed.xml'), { owned: new Set(['off.it']) });
    expect(rows.map((r) => [r[1], r[2], r[3]])).toEqual([
      [utc(2026, 11, 28, 11), utc(2026, 11, 28, 12), 'UTC'],
      [utc(2026, 11, 28, 13), utc(2026, 11, 28, 14), 'Senza offset'],
      // 'Minuti soltanto' is 13:00-14:00 UTC as well: a different-title overlap, keep-first drops it.
      [utc(2026, 11, 28, 16), utc(2026, 11, 28, 20), 'Senza stop'],
      [utc(2026, 11, 28, 20), utc(2026, 11, 28, 21), 'Negativo'],
    ]);
  });

  it('DST end (October): the repeated hour stays contiguous in UTC', async () => {
    const { rows } = await run(corpus('dst-oct.xml'), { owned: new Set(['dst.it']) });
    expect(rows.map((r) => [r[1], r[2], r[3]])).toEqual([
      [utc(2026, 10, 24, 23, 30), utc(2026, 10, 25, 0, 30), 'Prima del cambio'],
      [utc(2026, 10, 25, 0, 30), utc(2026, 10, 25, 1), 'Ora ripetuta A'],
      [utc(2026, 10, 25, 1), utc(2026, 10, 25, 2), 'Ora ripetuta B'],
      [utc(2026, 10, 25, 2), utc(2026, 10, 25, 3), 'Dopo il cambio'],
    ]);
  });

  it('DST start (March): the skipped hour leaves no gap in UTC', async () => {
    const { rows } = await run(corpus('dst-mar.xml'), { owned: new Set(['dst.it']) });
    expect(rows.map((r) => [r[1], r[2], r[3]])).toEqual([
      [utc(2027, 3, 28, 0), utc(2027, 3, 28, 1), 'Prima del salto'],
      [utc(2027, 3, 28, 1), utc(2027, 3, 28, 2), 'Dopo il salto'],
    ]);
  });

  it('duplicates and overlaps: exact dup dropped, same-title overlap merged, different-title keep-first, filler dropped', async () => {
    const { rows, res } = await run(corpus('duplicates-overlaps.xml'), { owned: new Set(['dup.it']) });
    expect(rows.map((r) => [r[1], r[2], r[3]])).toEqual([
      [utc(2026, 11, 28, 11), utc(2026, 11, 28, 12), 'Notiziario'],
      [utc(2026, 11, 28, 13), utc(2026, 11, 28, 14), 'Quiz della Sera'],
    ]);
    expect(res).toEqual({ channels: 1, programmes: 2, dropped: 4, capped: false });
  });

  it('empty and truncated documents', async () => {
    expect((await run(corpus('empty.xml'), { owned: new Set() })).res).toEqual({ channels: 0, programmes: 0, dropped: 0, capped: false });
    const t = await run(corpus('truncated.xml'), { owned: new Set(['tr.it']) });
    expect(t.rows.map((r) => r[3])).toEqual(['Completo']);
  });
});

describe('XML shapes', () => {
  it('attributes in any order, self-closing tags, empty/missing titles, nested markup, first title/desc win', async () => {
    const xml = doc([
      '<channel id="a"><display-name>A</display-name><icon src="i.png"/><icon src="second.png"/></channel>',
      '<channel id="b"/>',
      '<programme channel="a" stop="20261128130000 +0000" start="20261128120000 +0000"><title>One</title><desc/></programme>',
      '<programme stop="20261128140000 +0000" channel="a" start="20261128130000 +0000"><title/></programme>',
      '<programme start="20261128140000 +0000" channel="a" stop="20261128150000 +0000"><desc>d</desc></programme>',
      '<programme start="20261128150000 +0000" stop="20261128160000 +0000" channel="a"><title lang="it">Due</title><title lang="en">Two</title>' +
        '<desc>first</desc><desc>second</desc><credits><actor>X</actor></credits></programme>',
      '<programme start="garbage" stop="20261128160000 +0000" channel="a"><title>Bad</title></programme>',
      '<programme start="20261128160000 +0000" stop="20261128170000 +0000" channel="b"><title>B <i>x</i>y</title></programme>',
    ].join('\n'));
    const { rows, sink, res } = await run(xml, { owned: new Set(['a', 'b']) });
    expect(sink.chans).toEqual([{ id: 'a', names: ['A'], icon: 'i.png' }, { id: 'b', names: [] }]);
    expect(rows).toEqual([
      ['a', utc(2026, 11, 28, 12), utc(2026, 11, 28, 13), 'One', undefined],
      ['a', utc(2026, 11, 28, 15), utc(2026, 11, 28, 16), 'Due', 'first'],
      ['b', utc(2026, 11, 28, 16), utc(2026, 11, 28, 17), 'B xy', undefined],
    ]);
    expect(res.dropped).toBe(3);
  });

  it('fields: nested fields, an empty first title or desc, up to 8 non-empty display names', async () => {
    const at = 'start="20261128120000 +0000" stop="20261128130000 +0000"';
    const names = ['', ' 1 ', '2', ' ', '3', '4', '5', '6', '7', '8', '9'].map((n) => `<display-name>${n}</display-name>`).join('');
    const { rows, sink, res } = await run(doc([
      `<channel id="a"><title>no</title>${names}</channel>`,
      `<programme ${at} channel="a"><display-name>no</display-name><title>A<desc> in </desc>lost</title><title>B<title>C</title>lost</title></programme>`,
      `<programme ${at} channel="b"><title> </title><title>second</title></programme>`,
      `<programme ${at} channel="c"><title>T</title><desc> </desc><desc>second</desc></programme>`,
      `<programme ${at} channel="d"><title> x <sub>y</sub> z </title>outside</programme>`,
    ].join('')), { owned: new Set(['a', 'b', 'c', 'd']) });
    expect(sink.chans).toEqual([{ id: 'a', names: ['1', '2', '3', '4', '5', '6', '7', '8'] }]);
    expect(rows.map((r) => [r[0], r[3], r[4]])).toEqual([['a', 'C', 'in'], ['c', 'T', 'second'], ['d', 'x y z', undefined]]);
    expect(res.dropped).toBe(1);
  });

  it('a programme that starts (shift included) at the end of the window is dropped, counted once', async () => {
    const xml = doc([prog('w', '20261128120000 +0000', '20261128130000 +0000', 'In'), prog('w', '20261128130000 +0000', '20261128140000 +0000', 'At w1'),
      '<programme start="20261128130000 +0000" channel="w"><title>At w1, no stop</title></programme>'].join(''));
    const end = utc(2026, 11, 28, 14);
    const { rows, res } = await run(xml, { owned: new Set(['w']), shift: () => 60, window: [utc(2026, 11, 28, 0), end] });
    expect(rows.map((r) => [r[1], r[2], r[3]])).toEqual([[utc(2026, 11, 28, 13), end, 'In']]);
    expect(res).toEqual({ channels: 0, programmes: 1, dropped: 2, capped: false });
  });

  it('window keeps only intersecting programmes (times are not trimmed)', async () => {
    const xml = doc([10, 11, 12, 13].map((h) => prog('w', `20261128${h}0000 +0000`, `20261128${h + 1}0000 +0000`, `P${h}`)).join('\n'));
    const { rows } = await run(xml, { owned: new Set(['w']), window: [utc(2026, 11, 28, 11, 30), utc(2026, 11, 28, 13)] });
    expect(rows.map((r) => [r[1], r[3]])).toEqual([[utc(2026, 11, 28, 11), 'P11'], [utc(2026, 11, 28, 12), 'P12']]);
  });

  it('per-channel shift in minutes, asked once per channel', async () => {
    const xml = doc([prog('s', '20261128120000 +0000', '20261128130000 +0000', 'X'), prog('s', '20261128130000 +0000', '20261128140000 +0000', 'Y'),
      prog('t', '20261128120000 +0000', '20261128130000 +0000', 'Z')].join('\n'));
    const asked: string[] = [];
    const { rows } = await run(xml, { owned: new Set(['s', 't']), shift: (ch) => { asked.push(ch); return ch === 's' ? -60 : 0; } });
    expect(asked).toEqual(['s', 't']);
    expect(rows.map((r) => [r[0], r[1]])).toEqual([['s', utc(2026, 11, 28, 11)], ['s', utc(2026, 11, 28, 12)], ['t', utc(2026, 11, 28, 12)]]);
  });

  it('fillers: default list (case-insensitive) and a custom list', async () => {
    const titles = ['EPG non disponibile', 'no information', ' Nessuna informazione ', 'Vero', 'Segnaposto'];
    const xml = doc(titles.map((t, k) => prog('f', `2026112810${k}000 +0000`, `2026112810${k + 1}000 +0000`, t)).join('\n'));
    expect((await run(xml, { owned: new Set(['f']) })).rows.map((r) => r[3])).toEqual(['Vero', 'Segnaposto']);
    expect((await run(xml, { owned: new Set(['f']), fillers: ['segnaposto'] })).rows.map((r) => r[3]))
      .toEqual(['EPG non disponibile', 'no information', 'Nessuna informazione', 'Vero']);
  });

  it('dedupe across interleaved channel blocks uses the delivered tail', async () => {
    const parts: string[] = [];
    // 5,000 programmes on 'big' force a flush, then 'x' interleaves, then 'big' repeats its last airing.
    for (let k = 0; k < 5000; k++) { const s = utc(2026, 1, 1, 0) + k * 600; parts.push(`<programme start="${fmt(s)}" stop="${fmt(s + 600)}" channel="big"><title>T${k}</title></programme>`); }
    parts.push(prog('x', '20260101000000 +0000', '20260101010000 +0000', 'X'));
    const last = utc(2026, 1, 1, 0) + 4999 * 600;
    parts.push(`<programme start="${fmt(last)}" stop="${fmt(last + 600)}" channel="big"><title>T4999</title></programme>`);
    parts.push(`<programme start="${fmt(last + 300)}" stop="${fmt(last + 900)}" channel="big"><title>Other</title></programme>`);
    parts.push(`<programme start="${fmt(last + 600)}" stop="${fmt(last + 1200)}" channel="big"><title>After</title></programme>`);
    const { rows, sink, res } = await run(doc(parts.join('\n')), { owned: new Set(['big', 'x']), limits: { perChannel: 10_000 } });
    expect(rows.filter((r) => r[0] === 'big').map((r) => r[3]).slice(-2)).toEqual(['T4999', 'After']);
    expect(res.programmes).toBe(5002);
    expect(Math.max(...sink.batches)).toBeLessThanOrEqual(1000);
  });
});

function fmt(t: number): string {
  const d = new Date(t * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())} +0000`;
}

describe('caps', () => {
  const many = (channels: number, perCh: number, title = 'T'): Uint8Array => {
    const parts: string[] = [];
    for (let c = 0; c < channels; c++) parts.push(`<channel id="c${c}"><display-name>C${c}</display-name></channel>`);
    for (let c = 0; c < channels; c++) {
      for (let k = 0; k < perCh; k++) { const s = utc(2026, 11, 28, 0) + k * 3600; parts.push(`<programme start="${fmt(s)}" stop="${fmt(s + 3600)}" channel="c${c}"><title>${title}${k}</title></programme>`); }
    }
    return doc(parts.join('\n'));
  };
  const owned = new Set(Array.from({ length: 10 }, (_, c) => `c${c}`));

  it('defaults are the DESIGN values', () => {
    expect(XMLTV_LIMITS).toEqual({ channels: 100_000, programmes: 2_000_000, fieldBytes: 65_536, depth: 32, perChannel: 400 });
  });
  it('channels cap stops the ingest', async () => {
    const r = reader(split(many(10, 3), 64));
    const sink = collector();
    const res = await ingestXmltv(r, sink, { owned, window: ALL, limits: { channels: 4 } });
    expect(res).toMatchObject({ channels: 4, programmes: 0, capped: true });
    expect(r.cancelled).toBe(true);
  });
  it('programmes cap stops the ingest and delivers what was accepted', async () => {
    const { res, rows } = await run(many(10, 3), { owned, limits: { programmes: 5 } });
    expect(res).toMatchObject({ channels: 10, programmes: 5, capped: true });
    expect(rows.length).toBe(5);
  });
  it('perChannel cap drops the rest of a channel and goes on', async () => {
    const { res, rows } = await run(many(3, 6), { owned, limits: { perChannel: 2 } });
    expect(res).toEqual({ channels: 3, programmes: 6, dropped: 12, capped: true });
    expect(rows.map((r) => r[3])).toEqual(['T0', 'T1', 'T0', 'T1', 'T0', 'T1']);
  });
  it('fieldBytes cuts long fields', async () => {
    const { res, rows, sink } = await run(many(1, 1, 'x'.repeat(50)), { owned, limits: { fieldBytes: 10 } });
    expect(res.capped).toBe(true);
    expect(rows[0]?.[3]).toBe('xxxxxxxxxx');
    expect(sink.chans[0]?.names).toEqual(['C0']);
  });
  it('fieldBytes is exact when the text arrives in several callbacks', async () => {
    const xml = doc('<channel id="c0"><display-name>AB&amp;CD</display-name></channel>' +
      prog('c0', '20261128120000 +0000', '20261128130000 +0000', 'ab&amp;<![CDATA[cd]]>&lt;e', '<desc>12&gt;</desc>'));
    for (const every of [1, 3, 1000]) {
      for (const fieldBytes of [7, 6, 5, 4, 3, 2]) {
        const { res, rows, sink } = await run(split(xml, every), { owned, limits: { fieldBytes } });
        expect([rows[0]?.[3], rows[0]?.[4], sink.chans[0]?.names]).toEqual(['ab&cd<e'.slice(0, fieldBytes), '12>'.slice(0, fieldBytes), ['AB&CD'.slice(0, fieldBytes)]]);
        expect(res).toEqual({ channels: 1, programmes: 1, dropped: 0, capped: fieldBytes < 7 });
      }
    }
  });
  it('depth cap stops the ingest', async () => {
    const deep = doc(`<channel id="c0">${'<x>'.repeat(20)}${'</x>'.repeat(20)}</channel>${prog('c0', '20261128120000 +0000', '20261128130000 +0000', 'T')}`);
    const { res } = await run(deep, { owned, limits: { depth: 8 } });
    expect(res).toMatchObject({ programmes: 0, capped: true });
    expect((await run(deep, { owned })).res).toMatchObject({ programmes: 1, capped: false });
  });
});

describe('gzip', () => {
  const plain = corpus('entities-cdata.xml');
  const z = gz(plain);
  it.each([
    ['fflate', () => Promise.resolve(fflateGunzip())],
    ['native', () => Promise.resolve(nativeGunzip()!)],
    ['pick', () => pickGunzip()],
  ])('%s: gz body sniffed by magic bytes, split every 7 bytes, equals plain', async (_n, g) => {
    const a = await run(plain, { owned: new Set(['ent.it']) });
    const b = await run(split(z, 7), { owned: new Set(['ent.it']), gunzip: g });
    expect(b.rows).toEqual(a.rows);
    expect(b.res).toEqual(a.res);
  });
  it('magic split across the first two chunks is still detected', async () => {
    const b = await run([z.subarray(0, 1), z.subarray(1)], { owned: new Set(['ent.it']), gunzip: () => Promise.resolve(fflateGunzip()) });
    expect(b.rows.length).toBe(2);
  });
  it('a reader that fails while the head is sniffed: a plain body error cancels it only once its first 2 bytes are there', async () => {
    const boom = new Error('boom');
    const fails = async (good: Uint8Array[]) => {
      const r = reader(good);
      const read = r.read;
      let n = 0;
      r.read = () => (n++ < good.length ? read() : Promise.reject(boom));
      await expect(ingestXmltv(r, collector(), { owned: new Set(), window: ALL })).rejects.toBe(boom);
      return r.cancelled;
    };
    expect([await fails([]), await fails([plain.subarray(0, 1)]), await fails([plain.subarray(0, 1), plain.subarray(1, 9)]), await fails([plain])]).toEqual([false, false, true, true]);
  });
  it('gzip without a gunzip option is a typed error, the body is cancelled', async () => {
    const r = reader([z]);
    await expect(ingestXmltv(r, collector(), { owned: new Set(), window: ALL })).rejects.toThrow(/gzip/);
    expect(r.cancelled).toBe(true);
  });
  it('corrupt gzip rejects (fflate and native)', async () => {
    const bad = new Uint8Array(z);
    bad.fill(0xff, 12, 40);
    for (const g of [fflateGunzip(), nativeGunzip()!]) {
      await expect(ingestXmltv(reader([bad]), collector(), { owned: new Set(['ent.it']), window: ALL, gunzip: () => Promise.resolve(g) })).rejects.toThrow();
    }
  });
});

describe('name index during ingest', () => {
  it('auto-matched unowned channels are ingested; matches reach sink.channel', async () => {
    const xml = doc([
      '<channel id="rai1.xx"><display-name>Rai Uno HD</display-name></channel>',
      '<channel id="rai2.xx"><display-name>Rai 2</display-name></channel>',
      '<channel id="nomatch.xx"><display-name>Qualcosa</display-name></channel>',
      '<channel id="owned.xx"><display-name>Rai 1</display-name></channel>',
      prog('rai1.xx', '20261128120000 +0000', '20261128130000 +0000', 'R1'),
      prog('rai2.xx', '20261128120000 +0000', '20261128130000 +0000', 'R2'),
      prog('nomatch.xx', '20261128120000 +0000', '20261128130000 +0000', 'N'),
      prog('owned.xx', '20261128120000 +0000', '20261128130000 +0000', 'O'),
    ].join('\n'));
    const src = ['IT: Rai 1 FHD', 'Rai 3'];
    const { rows, sink } = await run(xml, { owned: new Set(['owned.xx']), nameIndex: buildNameIndex((i) => src[i]!, src.length) });
    expect(sink.chans.map((c) => [c.id, c.match?.idx, c.match?.kind])).toEqual([
      ['rai1.xx', 0, 'auto'], ['rai2.xx', undefined, undefined], ['nomatch.xx', undefined, undefined], ['owned.xx', undefined, undefined],
    ]);
    expect(rows.map((r) => r[3])).toEqual(['R1', 'O']);
  });
});
