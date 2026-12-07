import { describe, expect, it } from 'vitest';
import type { Track } from '@monktv/player/types';
import { strings } from './strings';
import { codecName, detailOf, kindOf, languageName, trackItems, type Item } from './tracks';

const it_ = strings.it;
const en = strings.en;
const rows = (items: Item[]) => items.map((x) => [x.head ?? '', x.title, x.note]);

// The owner's film, from an Xtream panel: the file's three Italian tracks (their titles only), the add-ons' files.
const file: Track[] = [
  { id: '1', label: 'FORCED', language: 'ita' },
  { id: '2', label: 'REGOLARI', language: 'ita' },
  { id: '3', label: 'NON UDENTI', language: 'ita' },
];
const os = (id: string, language: string, label = ''): Track => ({ id, label, language, from: 'OpenSubtitles v3' });

describe('a track', () => {
  it('names its language in the app language, from any code', () => {
    expect(languageName('ita', 'it')).toBe('Italiano');
    expect(languageName('eng', 'it')).toBe('Inglese');
    expect(languageName('en-US', 'en')).toBe('English');
    expect(languageName('pob', 'it')).toBe('Portoghese');
    expect(languageName('ger', 'en')).toBe('German');
    expect(languageName('und', 'en')).toBeUndefined();
    expect(languageName('', 'en')).toBeUndefined();
    expect(languageName(undefined, 'it')).toBeUndefined();
  });

  it('says its kind from the engine, else from its title', () => {
    expect(kindOf(file[0]!)).toEqual({ forced: true, sdh: false, commentary: false });
    expect(kindOf(file[1]!)).toEqual({ forced: false, sdh: false, commentary: false });
    expect(kindOf(file[2]!).sdh).toBe(true);
    expect(kindOf({ id: 'a', label: 'English SDH', language: 'en' }).sdh).toBe(true);
    expect(kindOf({ id: 'a', label: '', sdh: true }).sdh).toBe(true);
    expect(kindOf({ id: 'a', label: "Director's Commentary" }).commentary).toBe(true);
  });

  it('keeps its title only when it says more than its language and kind', () => {
    for (const t of file) expect(detailOf(t, 'it')).toBe('');
    expect(detailOf({ id: 'a', label: 'eng', language: 'eng' }, 'it')).toBe('');
    expect(detailOf({ id: 'a', label: 'English [CC]', language: 'eng' }, 'it')).toBe('');
    expect(detailOf({ id: 'a', label: 'English (AAC 5.1)', language: 'en' }, 'en')).toBe('');
    expect(detailOf({ id: 'a', label: 'Signs & Songs', language: 'en' }, 'en')).toBe('Signs & Songs');
    expect(detailOf(os('x', 'eng', 'Spider-Man.2026.1080p.WEB-DL'), 'it')).toBe('Spider-Man.2026.1080p.WEB-DL');
  });

  it('names an audio codec as ARVIO does', () => {
    expect(codecName('eac3')).toBe('E-AC3');
    expect(codecName('ec-3')).toBe('E-AC3');
    expect(codecName('ac-3')).toBe('AC3');
    expect(codecName('mp4a.40.2')).toBe('AAC');
    expect(codecName('truehd', 'Atmos')).toBe('TrueHD Atmos');
    expect(codecName('dts', 'DTS-HD MA')).toBe('DTS-HD');
    expect(codecName(undefined)).toBeUndefined();
  });
});

describe('the sheet', () => {
  it("says what each of the owner's rows is and where it comes from", () => {
    const text = file.concat(os('x0', 'ita'), os('x1', 'eng'), os('x2', 'eng'), os('x3', 'eng'));
    const items = trackItems({ audio: [], text, textId: '2' }, ['it', 'en'], 'it', it_, new Set());
    expect(rows(items)).toEqual([
      ['Sottotitoli', 'Disattivati', ''],
      ['', 'Italiano', 'Nel file · Forzati'],
      ['', 'Italiano', 'Nel file'],
      ['', 'Italiano', 'Nel file · Non udenti'],
      ['', 'Italiano', 'OpenSubtitles v3'],
      ['', 'Inglese', 'OpenSubtitles v3 · File 1'],
      ['', 'Inglese', 'OpenSubtitles v3 · File 2'],
      ['', 'Inglese', 'OpenSubtitles v3 · File 3'],
    ]);
    expect(items.filter((x) => x.type === 'track' && x.selected).map((x) => x.type === 'track' && x.id)).toEqual(['2']);
  });

  it("lists audio in the stream's order with its kind, channels and codec", () => {
    const audio: Track[] = [
      { id: '0', label: 'Italiano', language: 'ita', channels: 6, codec: 'eac3' },
      { id: '1', label: 'English', language: 'eng', channels: 2, codec: 'mp4a.40.2' },
      { id: '2', label: 'Commentary', language: 'eng', commentary: true },
      { id: '3', label: '' },
    ];
    const items = trackItems({ audio, text: [], audioId: '1' }, ['en'], 'en', en, new Set());
    expect(rows(items)).toEqual([
      ['Audio', 'Italian', '5.1 · E-AC3'],
      ['', 'English', 'Stereo · AAC'],
      ['', 'English', 'Commentary'],
      ['', 'Track 4', ''],
      ['Subtitles', 'Off', ''],
    ]);
    expect(items[1]!.type === 'track' && items[1]!.selected).toBe(true);
  });

  it('puts the profile languages first, then every other language by name, a long one collapsed', () => {
    const text: Track[] = [
      os('x0', 'eng'),
      os('x1', 'fre'),
      os('x2', 'ger'),
      { id: 'fr', label: '', language: 'fra' },
      ...Array.from({ length: 6 }, (_, i) => os(`s${i}`, 'spa')),
      os('x3', 'ita'),
      os('x4', 'ara'),
      { id: 'u', label: 'Director' },
    ];
    const items = trackItems({ audio: [], text, textId: 's5' }, ['it', 'en'], 'it', it_, new Set());
    expect(rows(items)).toEqual([
      ['Sottotitoli', 'Disattivati', ''],
      ['', 'Italiano', 'OpenSubtitles v3'],
      ['', 'Inglese', 'OpenSubtitles v3'],
      ['', 'Director', 'Nel file'],
      ['Altre lingue', 'Arabo', 'OpenSubtitles v3'],
      ['', 'Francese', 'Nel file'],
      ['', 'Francese', 'OpenSubtitles v3'],
      ['', 'Spagnolo', 'OpenSubtitles v3 · File 1'],
      ['', 'Spagnolo', 'OpenSubtitles v3 · File 2'],
      ['', 'Spagnolo', 'OpenSubtitles v3 · File 3'],
      // The one playing stays in view.
      ['', 'Spagnolo', 'OpenSubtitles v3 · File 6'],
      ['', 'Mostra tutti (6)', 'Spagnolo'],
      ['', 'Tedesco', 'OpenSubtitles v3'],
    ]);
    const more = items.find((x) => x.type === 'more')!;
    expect(more.type === 'more' && more.group).toBe('es');
    const whole = trackItems({ audio: [], text, textId: 's5' }, ['it', 'en'], 'it', it_, new Set(['es']));
    expect(whole.filter((x) => x.title === 'Spagnolo')).toHaveLength(6);
    expect(whole.some((x) => x.type === 'more')).toBe(false);
  });

  it('drops no language, whatever the profile asks', () => {
    const langs = ['ara', 'bul', 'ces', 'dan', 'ell', 'fin', 'heb', 'hun', 'jpn', 'kor', 'nld', 'pol', 'rus', 'swe'];
    const text = langs.map((l, i) => os(`x${i}`, l));
    const items = trackItems({ audio: [], text }, ['it'], 'en', en, new Set());
    expect(items.filter((x) => x.type === 'track' && x.id !== null)).toHaveLength(langs.length);
    const names = items.slice(1).map((x) => x.title);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
    expect(items[1]!.head).toBe('Other languages');
  });
});
