import { describe, expect, it } from 'vitest';
import { languageName, type Track } from '@monktv/player/types';
import { strings } from './strings';
import {
  audioLabel,
  audioRows,
  codecName,
  detailOf,
  kindOf,
  mySubtitles,
  newTracks,
  subtitleLabel,
  subtitleRows,
  versionRows,
  type Row,
} from './tracks';

const it_ = strings.it;
const en = strings.en;
const rows = (items: Row[]) => items.map((x) => [x.head ?? '', x.title, x.note, x.count, x.selected]);

// A film from an Xtream panel: the file's three Italian tracks (their titles only), then the add-ons' files.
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
    expect(languageName('pob', 'it')).toBe('Portoghese (Brasile)');
    expect(languageName('ger', 'en')).toBe('German');
    // OpenSubtitles' own codes.
    expect(languageName('spl', 'it')).toBe('Spagnolo (America Latina)');
    expect(languageName('zht', 'en')).toBe('Chinese (Traditional)');
    expect(languageName('mne', 'en')).toBe('Serbian');
    expect(languageName('sin', 'it')).toBe('Singalese');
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

  it('names an audio codec in short words', () => {
    expect(codecName('eac3')).toBe('E-AC3');
    expect(codecName('ec-3')).toBe('E-AC3');
    expect(codecName('ac-3')).toBe('AC3');
    expect(codecName('mp4a.40.2')).toBe('AAC');
    expect(codecName('truehd', 'Atmos')).toBe('TrueHD Atmos');
    // Media3's MIME types (audio/…): MPEG audio by its layer, TrueHD with a hyphen.
    expect(codecName('mpeg-L2')).toBe('MP2');
    expect(codecName('mpeg')).toBe('MP3');
    expect(codecName('mpeg-L1')).toBeUndefined();
    expect(codecName('true-hd')).toBe('TrueHD');
    expect(codecName('ac4')).toBe('AC-4');
  });
});

describe('the Audio panel', () => {
  const audio: Track[] = [
    { id: '0', label: 'Italiano', language: 'ita', channels: 6, codec: 'eac3' },
    { id: '1', label: 'English', language: 'eng', channels: 2, codec: 'mp4a.40.2' },
    { id: '2', label: 'Commentary', language: 'eng', commentary: true },
    { id: '3', label: '' },
    { id: '4', label: '', language: 'sin' },
    { id: '5', label: '', language: 'und' },
  ];

  it("lists every track in the stream's order with its kind, channels and codec", () => {
    expect(rows(audioRows({ audio, text: [], audioId: '1' }, 'en', en))).toEqual([
      ['', 'Italian', '5.1 · E-AC3', 1, false],
      ['', 'English', 'Stereo · AAC', 1, true],
      ['', 'English', 'Commentary', 1, false],
      ['', 'Track 1', '', 1, false],
      ['', 'Sinhala', '', 1, false],
      ['', 'Track 2', '', 1, false],
    ]);
    expect(audioLabel({ audio, text: [], audioId: '5' }, 'en', en)).toBe('Track 2');
  });

  it('says which track this device cannot decode, and a press on it selects nothing', () => {
    const ac4: Track = { id: '1', label: '', language: 'ron', codec: 'ac-4', playable: false };
    const list = audioRows({ audio: [audio[0]!, ac4], text: [] }, 'en', en);
    expect(rows(list)).toEqual([
      ['', 'Italian', '5.1 · E-AC3', 1, true],
      ['', 'Romanian', 'Not playable on this device · AC-4', 1, false],
    ]);
    expect(list[1]!.id).toBeNull();
  });

  it('lists a single track too, checked, and its chip says its language and channels', () => {
    const one = { audio: audio.slice(0, 1), text: [] };
    expect(rows(audioRows(one, 'it', it_))).toEqual([['', 'Italiano', '5.1 · E-AC3', 1, true]]);
    expect(audioLabel(one, 'it', it_)).toBe('Italiano 5.1');
    expect(audioLabel({ audio, text: [], audioId: '1' }, 'en', en)).toBe('English Stereo');
    expect(audioLabel({ audio: [], text: [] }, 'en', en)).toBeUndefined();
  });
});

describe('the Subtitles panel', () => {
  it("names each of the profile's languages once; one with several versions opens its page", () => {
    const text = file.concat(os('x0', 'ita'), os('x1', 'eng'));
    const s = { audio: [], text, textId: '2' };
    expect(rows(subtitleRows(s, ['it', 'en'], 'it', it_))).toEqual([
      ['', 'Disattivati', '', 1, false],
      // The playing language says which version plays.
      ['', 'Italiano', 'Nel file', 4, true],
      ['', 'Inglese', 'OpenSubtitles v3', 1, false],
    ]);
    // Inside Italiano: the file's versions first, then the add-on's.
    expect(rows(versionRows(s, 'it', 'it', it_))).toEqual([
      ['', 'Nel file', 'Forzati', 1, false],
      ['', 'Nel file', '', 1, true],
      ['', 'Nel file', 'Per non udenti', 1, false],
      ['', 'OpenSubtitles v3', '', 1, false],
    ]);
    // A language with one version is that track: a press selects it.
    expect(subtitleRows(s, ['it', 'en'], 'it', it_)[2]!.id).toBe('x1');
    expect(subtitleRows(s, ['it', 'en'], 'it', it_)[1]!.id).toBeNull();
    expect(subtitleLabel(s, 'it', it_)).toBe('Italiano');
    expect(subtitleLabel({ ...s, textId: null }, 'it', it_)).toBe('Sottotitoli disattivati');
  });

  it("numbers an add-on's untitled files of a language", () => {
    const text = [os('x1', 'eng'), os('x2', 'eng'), os('x3', 'eng', 'Dune.Part.Two.2024.WEB')];
    expect(rows(versionRows({ audio: [], text, textId: 'x2' }, 'en', 'en', en))).toEqual([
      ['', 'OpenSubtitles v3', 'File 1', 1, false],
      ['', 'OpenSubtitles v3', 'File 2', 1, true],
      ['', 'OpenSubtitles v3', 'Dune.Part.Two.2024.WEB', 1, false],
    ]);
  });

  it('names what each version was made for, the one timed to the source first and so noted', () => {
    // As play/controller.ts timedFirst lists them for a "1080p.BluRay.x264-GROUPA" video.
    const rel = (id: string, release: string, more: Partial<Track> = {}): Track => ({
      ...os(id, 'eng'),
      release,
      ...more,
    });
    const text = [
      rel('x4', 'Sintel.2010.1080p.BluRay.x264-GROUPA', { matches: true }),
      rel('x3', 'Sintel.2010.1080p.BluRay.x264-GROUPA-HI', { matches: true, sdh: true }),
      rel('x2', 'Sintel.2010.720p.BluRay.x264-GROUPB'),
      rel('x0', 'Sintel.2010.1080p.MA.WEB-DL.DDP5.1.Atmos.H.264 (SDH)', { sdh: true }),
      rel('x5', 'Sintel.2010'),
      os('x6', 'eng'),
    ];
    const s = { audio: [], text, textId: 'x4' };
    expect(rows(versionRows(s, 'en', 'it', it_))).toEqual([
      ['', 'OpenSubtitles v3', 'Adatto a questa fonte · BluRay · GROUPA', 1, true],
      ['', 'OpenSubtitles v3', 'Adatto a questa fonte · Per non udenti · BluRay · GROUPA', 1, false],
      ['', 'OpenSubtitles v3', 'BluRay · GROUPB', 1, false],
      ['', 'OpenSubtitles v3', 'Per non udenti · WEB-DL · 1080p', 1, false],
      // A name that says no cut nor group, and none: numbered among those.
      ['', 'OpenSubtitles v3', 'File 1', 1, false],
      ['', 'OpenSubtitles v3', 'File 2', 1, false],
    ]);
    expect(rows(versionRows(s, 'en', 'en', en))[0]).toEqual([
      '',
      'OpenSubtitles v3',
      'Matches this source · BluRay · GROUPA',
      1,
      true,
    ]);
    // The language's row says which plays.
    expect(rows(subtitleRows(s, ['en'], 'en', en))[1]).toEqual([
      '',
      'English',
      'OpenSubtitles v3 · Matches this source · BluRay · GROUPA',
      6,
      true,
    ]);
  });

  it('a file found by the hash has no name: it says it matches, and the unnamed ones after it number without it', () => {
    const text = [os('h', 'eng'), os('x1', 'eng'), os('x2', 'eng')];
    text[0] = { ...text[0]!, matches: true };
    const s = { audio: [], text, textId: 'h' };
    expect(rows(versionRows(s, 'en', 'en', en))).toEqual([
      ['', 'OpenSubtitles v3', 'Matches this source', 1, true],
      ['', 'OpenSubtitles v3', 'File 1', 1, false],
      ['', 'OpenSubtitles v3', 'File 2', 1, false],
    ]);
  });

  it('puts the profile languages first, then the tracks with no language, then every other language by name', () => {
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
    expect(rows(subtitleRows({ audio: [], text, textId: 's5' }, ['it', 'en'], 'it', it_))).toEqual([
      ['', 'Disattivati', '', 1, false],
      ['', 'Italiano', 'OpenSubtitles v3', 1, false],
      ['', 'Inglese', 'OpenSubtitles v3', 1, false],
      ['', 'Director', 'Nel file', 1, false],
      ['Altre lingue', 'Arabo', 'OpenSubtitles v3', 1, false],
      ['', 'Francese', '', 2, false],
      ['', 'Spagnolo', 'OpenSubtitles v3 · File 6', 6, true],
      ['', 'Tedesco', 'OpenSubtitles v3', 1, false],
    ]);
  });

  it('drops no language, whatever the profile asks', () => {
    const langs = ['ara', 'bul', 'ces', 'dan', 'ell', 'fin', 'heb', 'hun', 'jpn', 'kor', 'nld', 'pol', 'rus', 'swe'];
    const items = subtitleRows({ audio: [], text: langs.map((l, i) => os(`x${i}`, l)) }, ['it'], 'en', en);
    expect(items).toHaveLength(langs.length + 1);
    const names = items.slice(1).map((x) => x.title);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')));
    expect(items[1]!.head).toBe('Other languages');
  });
});

describe('the Subtitles panel, every language named', () => {
  // The languages OpenSubtitles v3 answers for a widely subtitled film, in its order, after the file's own tracks.
  const V3 = (
    'ara ben bul ces dan deu ell eng fas fin fra hrv ind ita jpn kor msa nld pol ron rus sin spa spl spn sqi ' +
    'srp swe tha tur urd vie'
  ).split(' ');
  const film = (): Track[] => file.concat(V3.map((l, i) => os(`o${i}`, l)));

  it("names every language OpenSubtitles answers, never by a track's number", () => {
    const items = subtitleRows({ audio: [], text: film(), textId: 'o21' }, ['it', 'en'], 'it', it_);
    const titles = items.map((x) => x.title);
    expect(titles.filter((x) => /Traccia/.test(x))).toEqual([]);
    expect(titles.slice(0, 3)).toEqual(['Disattivati', 'Italiano', 'Inglese']);
    expect(items[3]!.head).toBe('Altre lingue');
    for (const name of ['Singalese', 'Urdu', 'Persiano', 'Ceco', 'Tedesco', 'Spagnolo (America Latina)'])
      expect(titles).toContain(name);
    // 'spa' and 'spn' are one Spanish, Latin American Spanish its own row, next to it.
    const es = titles.indexOf('Spagnolo');
    expect(items[es]!.count).toBe(2);
    expect(titles[es + 1]).toBe('Spagnolo (America Latina)');
    // Each language once; the others by name.
    expect(new Set(titles).size).toBe(titles.length);
    const others = titles.slice(3);
    expect(others).toEqual([...others].sort((a, b) => a.localeCompare(b, 'it')));
    expect(subtitleLabel({ audio: [], text: film(), textId: 'o21' }, 'it', it_)).toBe('Singalese');
  });

  it("puts a profile language's regions right after it, each its own row", () => {
    const text = [os('p0', 'pob'), os('p1', 'por'), os('p2', 'pob'), os('e0', 'eng'), os('z0', 'zht'), os('z1', 'chi')];
    expect(rows(subtitleRows({ audio: [], text }, ['pt'], 'it', it_))).toEqual([
      ['', 'Disattivati', '', 1, true],
      ['', 'Portoghese', 'OpenSubtitles v3', 1, false],
      ['', 'Portoghese (Brasile)', '', 2, false],
      ['Altre lingue', 'Cinese', 'OpenSubtitles v3', 1, false],
      ['', 'Cinese (tradizionale)', 'OpenSubtitles v3', 1, false],
      ['', 'Inglese', 'OpenSubtitles v3', 1, false],
    ]);
    expect(rows(versionRows({ audio: [], text, textId: 'p2' }, 'pt-BR', 'it', it_))).toEqual([
      ['', 'OpenSubtitles v3', 'File 1', 1, false],
      ['', 'OpenSubtitles v3', 'File 2', 1, true],
    ]);
  });

  it('names an unknown code in capitals, and numbers only the tracks with no language and no title', () => {
    const text: Track[] = [
      os('x0', 'eng'),
      { id: 'a', label: '' },
      { id: 'b', label: 'Director' },
      { id: 'c', label: '', language: 'und' },
      os('x1', 'isv'),
    ];
    expect(rows(subtitleRows({ audio: [], text, textId: 'c' }, ['en'], 'en', en))).toEqual([
      ['', 'Off', '', 1, false],
      ['', 'English', 'OpenSubtitles v3', 1, false],
      ['', 'Track 1', 'In the file', 1, false],
      ['', 'Director', 'In the file', 1, false],
      ['', 'Track 2', 'In the file', 1, true],
      ['Other languages', 'ISV', 'OpenSubtitles v3', 1, false],
    ]);
    expect(subtitleLabel({ audio: [], text, textId: 'c' }, 'en', en)).toBe('Track 2');
  });
});

describe('a frozen list', () => {
  it('counts the tracks that came after it, and asks to freeze again when one of its own is gone', () => {
    const a = [os('x0', 'eng')];
    const b = a.concat(os('x1', 'ita'), os('x2', 'fre'));
    expect(newTracks(a, a)).toBe(0);
    expect(newTracks(a, b)).toBe(2);
    expect(newTracks(b, a)).toBe(-1);
    expect(newTracks(a, [])).toBe(-1);
    // An empty list has nothing on screen to move: it takes what came.
    expect(newTracks([], b)).toBe(-1);
    expect(newTracks([], [])).toBe(0);
  });
});

describe('only my languages', () => {
  const ids = (l: readonly Track[]) => l.map((t) => t.id);
  const addons = [os('a', 'eng'), os('b', 'pob'), os('c', 'fre'), os('d', 'spa'), os('e', 'eng')];
  it('shows only the first language, with its regions, when there is one', () => {
    expect(ids(mySubtitles(addons, ['en']))).toEqual(['a', 'e']);
    expect(ids(mySubtitles(addons, ['pt']))).toEqual(['b']);
  });
  it('shows the second language when the first is missing, and both when both are there', () => {
    expect(ids(mySubtitles(addons, ['it', 'fr']))).toEqual(['c']);
    expect(ids(mySubtitles(addons, ['en', 'es']))).toEqual(['a', 'd', 'e']);
  });
  it('shows them all when none is in those languages, or when there are none to keep to', () => {
    expect(mySubtitles(addons, ['it', 'de'])).toBe(addons);
    expect(mySubtitles(addons, [])).toBe(addons);
  });
  it("keeps the file's own tracks and the one that plays", () => {
    const all = [...file, ...addons];
    expect(ids(mySubtitles(all, ['en']))).toEqual(['1', '2', '3', 'a', 'e']);
    expect(ids(mySubtitles(all, ['en'], 'd'))).toEqual(['1', '2', '3', 'a', 'd', 'e']);
    // The file's Italian is the profile's: the add-ons' others go.
    expect(ids(mySubtitles(all, ['it']))).toEqual(['1', '2', '3']);
  });
});
