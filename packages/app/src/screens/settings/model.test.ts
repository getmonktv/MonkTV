import { describe, expect, it } from 'vitest';
import { SourceError } from '@monktv/sources';
import { listOf } from '@monktv/sources/testing';
import type { RowDef } from '@monktv/catalog';
import { reasonOf } from '../../state/sources';
import {
  ADD_BLOCKS,
  KIND_FORM,
  SHIFT_STEPS,
  accountLine,
  addInput,
  audioChoice,
  audioPatch,
  defaultRowName,
  filterGroups,
  groupRows,
  guideLine,
  guideLink,
  isAddKind,
  noGuide,
  rowState,
  shiftLabel,
  sourcesFocus,
  sourcesValue,
  secondChoice,
  syncLine,
  secondPatch,
  textChoice,
  textPatch,
  visibleNeeds,
  withCurrent,
  yearChoices,
  yearsLabel,
} from './model';
import { strings } from './strings';

describe('settings model', () => {
  it("says a source's guide: in use, none, or why its link failed with the guide kept", () => {
    const guide = { matched: 1240, channels: 1500, until: 2_000_000, at: 5 };
    expect(guideLine(undefined)).toBeUndefined();
    expect(guideLine({ from: 'panel', own: true, guide })).toEqual({
      key: 'ok',
      from: 'panel',
      matched: 1240,
      channels: 1500,
      until: 2_000_000,
    });
    expect(guideLine({ from: 'none', own: false })).toEqual({ key: 'none' });
    expect(guideLine({ from: 'user', own: true, error: 'timeout', guide })).toEqual({
      key: 'failed',
      from: 'user',
      error: 'timeout',
      kept: 5,
    });
    expect(guideLine({ from: 'user', own: false, error: 'not-found' })).toEqual({
      key: 'failed',
      from: 'user',
      error: 'not-found',
    });
    expect(guideLink({ from: 'user', own: true, guide })).toBe('user');
    expect(guideLink({ from: 'panel', own: true, error: 'format' })).toBe('own');
    expect(guideLink({ from: 'none', own: false })).toBe('none');
    expect(
      [undefined, { from: 'none', own: false } as const, { from: 'panel', own: true, guide } as const].map(noGuide),
    ).toEqual([false, true, false]);
  });

  it('offers any link first, then the kinds under IPTV, Media server and Add-ons', () => {
    expect(ADD_BLOCKS.map((b) => [b.group, b.kinds])).toEqual([
      [undefined, ['link']],
      ['iptv', ['xtream', 'm3u', 'stalker']],
      ['server', ['jellyfin']],
      ['addons', ['stremio']],
    ]);
    expect(ADD_BLOCKS.flatMap((b) => b.kinds).sort()).toEqual(Object.keys(KIND_FORM).sort());
    expect([isAddKind('m3u'), isAddKind('constructor'), isAddKind(undefined)]).toEqual([true, false, false]);
  });

  it('maps addSource failures to messages', () => {
    expect(reasonOf(new SourceError('auth', 'x'))).toBe('auth');
    expect(reasonOf(new SourceError('blocked-here', 'x'))).toBe('blocked-here');
    expect(reasonOf(new Error('boom'))).toBe('other');
    expect(reasonOf(undefined)).toBe('other');
    expect(reasonOf(new SourceError('not-ready', 'x'))).toBe('other');
  });

  it('any link sends only the fields the source asked for', () => {
    const f = { url: '  http://h:1/  ', user: ' u ', pass: ' p ', mac: '', epg: '' };
    expect(addInput({ ...f, url: ' ' }, 'link', [])).toBe('empty');
    expect(addInput(f, 'link', [])).toEqual({ url: 'http://h:1/' });
    expect(addInput(f, 'link', ['user', 'pass'])).toEqual({ url: 'http://h:1/', user: 'u', pass: ' p ' });
    expect(addInput(f, 'link', ['mac'])).toBe('missing');
    expect(addInput({ ...f, epg: ' http://g/x.xml ' }, 'link', [], true)).toEqual({
      url: 'http://h:1/',
      epg: 'http://g/x.xml',
      playlist: true,
    });
  });

  it('a chosen kind sends itself and its filled fields; a playlist says it is one', () => {
    const f = { url: ' http://h:1 ', user: ' u ', pass: 'p', mac: '', epg: ' http://g/x.xml ' };
    expect(addInput(f, 'xtream', [])).toEqual({
      url: 'http://h:1',
      kind: 'xtream',
      user: 'u',
      pass: 'p',
      epg: 'http://g/x.xml',
    });
    // An empty field the kind needs is left to the source (the link may carry it): it answers with `needs`.
    expect(addInput({ ...f, user: '', pass: '' }, 'xtream', [])).toEqual({
      url: 'http://h:1',
      kind: 'xtream',
      epg: 'http://g/x.xml',
    });
    expect(addInput(f, 'm3u', ['user'])).toEqual({
      url: 'http://h:1',
      kind: 'm3u',
      playlist: true,
      epg: 'http://g/x.xml',
    });
    // Optional fields only when filled; no guide link where the kind takes none.
    expect(addInput({ ...f, pass: '' }, 'jellyfin', [])).toEqual({ url: 'http://h:1', kind: 'jellyfin', user: 'u' });
    expect(addInput({ ...f, mac: '00:1A:79:00:00:01' }, 'stalker', [])).toEqual({
      url: 'http://h:1',
      kind: 'stalker',
      mac: '00:1A:79:00:00:01',
      user: 'u',
      pass: 'p',
    });
    expect(addInput(f, 'stremio', [], false)).toEqual({ url: 'http://h:1', kind: 'stremio' });
  });

  it('shows the sign-in fields only for the link they were asked for', () => {
    const asked = { url: 'http://h:1', needs: ['user', 'pass'] as const };
    expect(visibleNeeds(undefined, 'http://h:1')).toEqual([]);
    expect(visibleNeeds(asked, 'http://h:1')).toEqual(['user', 'pass']);
    expect(visibleNeeds(asked, '  http://h:1 ')).toEqual(['user', 'pass']);
    // Another link hides them; the same link again shows them again.
    expect(visibleNeeds(asked, 'http://h:1/get.php?username=a&password=b')).toEqual([]);
    expect(visibleNeeds(asked, 'http://h:1')).toEqual(['user', 'pass']);
  });

  it('never sends a sign-in field asked for another link', () => {
    const asked = { url: 'http://h:1', needs: ['user', 'pass'] as const };
    const url = 'http://h:1/get.php?username=a&password=b';
    const f = { url, user: '', pass: '', mac: '', epg: '' };
    expect(addInput(f, 'link', visibleNeeds(asked, url))).toEqual({ url });
  });

  it('says one state per source row, the first that applies', () => {
    const now = Date.UTC(2026, 11, 1);
    const later = now / 1000 + 86400,
      past = now / 1000 - 1;
    const all = { syncing: true, failed: true, account: { expires: past } };
    expect(rowState({ enabled: false }, all, now)).toEqual({ key: 'off', tone: 'ash' });
    expect(rowState({ enabled: true }, all, now)).toEqual({ key: 'syncing', tone: 'ash' });
    expect(rowState({ enabled: true }, { ...all, syncing: false }, now)).toEqual({ key: 'failed', tone: 'bone' });
    expect(rowState({ enabled: true }, { ...all, syncing: false, failed: false }, now)).toEqual({
      key: 'expired',
      date: past,
      tone: 'bone',
    });
    expect(rowState({ enabled: true }, { syncing: false, failed: false, account: { expires: later } }, now)).toEqual({
      key: 'expires',
      date: later,
      tone: 'ash',
    });
    expect(rowState({ enabled: true }, { syncing: false, failed: false, account: undefined }, now)).toEqual({
      key: 'none',
      tone: 'ash',
    });
  });

  it('labels the guide time shift', () => {
    expect(shiftLabel(0, 'Nessuno')).toBe('Nessuno');
    expect(shiftLabel(30, 'None')).toBe('+30 min');
    expect(shiftLabel(-30, 'None')).toBe('-30 min');
    expect(shiftLabel(60, 'None')).toBe('+1 h');
    expect(shiftLabel(90, 'None')).toBe('+1 h 30 min');
    expect(shiftLabel(-720, 'None')).toBe('-12 h');
    expect(SHIFT_STEPS.length).toBe(49);
    expect(SHIFT_STEPS[0]).toBe(-720);
    expect(SHIFT_STEPS[24]).toBe(0);
    expect(SHIFT_STEPS[48]).toBe(720);
  });

  it('counts the sources and the ones to check', () => {
    const now = Date.UTC(2026, 11, 1);
    const a = { id: 'a', enabled: true },
      b = { id: 'b', enabled: true },
      c = { id: 'c', enabled: false };
    expect(sourcesValue([], {}, {}, now)).toEqual({ count: 0, check: 0 });
    expect(sourcesValue([a, b, c], {}, { a: { expires: now / 1000 + 60 } }, now)).toEqual({ count: 3, check: 0 });
    // A failed sync and an expired account need a look; a source that is off does not.
    expect(sourcesValue([a, b, c], { a: 'auth', c: 'auth' }, { b: { expires: now / 1000 - 60 } }, now)).toEqual({
      count: 3,
      check: 2,
    });
  });

  it('gives the focus back to a row that still exists', () => {
    expect(sourcesFocus(undefined, 2)).toBe('settings-add');
    expect(sourcesFocus('src-1', 2)).toBe('src-1');
    expect(sourcesFocus('src-1-on', 2)).toBe('src-1-on');
    expect(sourcesFocus('src-2', 2)).toBe('src-1');
    expect(sourcesFocus('src-0', 0)).toBe('settings-add');
    expect(sourcesFocus('settings-add', 0)).toBe('settings-add');
    // Extras rows count apart.
    expect(sourcesFocus('ext-2', 0, 2)).toBe('ext-1');
    expect(sourcesFocus('ext-1', 3, 2)).toBe('ext-1');
    expect(sourcesFocus('ext-0', 3, 0)).toBe('settings-add');
  });

  it('lists a source’s groups in the user’s order, with their counts', () => {
    const ch = [
      { group: 'News' },
      { group: 'Sport' },
      { group: 'News' },
      {},
      { group: 'Adult', adult: true },
      { group: 'Kids' },
    ];
    const list = listOf(ch.map((c, i) => ({ id: String(i), name: 'x', ...c })));
    expect(groupRows(list, undefined, false)).toEqual([
      { name: 'News', count: 2, hidden: false },
      { name: 'Sport', count: 1, hidden: false },
      { name: 'Kids', count: 1, hidden: false },
    ]);
    expect(
      groupRows(list, { order: ['Kids', 'Gone'], hidden: ['Sport'] }, true).map((g) => [g.name, g.hidden]),
    ).toEqual([
      ['Kids', false],
      ['News', false],
      ['Sport', true],
      ['Adult', false],
    ]);
  });

  it('filters groups by folded text', () => {
    const rows = ['🌍 Sport', 'IT | SPORT HD', 'Notizie', 'Città'].map((name) => ({ name, count: 1, hidden: false }));
    expect(filterGroups(rows, 'spo').map((r) => r.name)).toEqual(['🌍 Sport', 'IT | SPORT HD']);
    expect(filterGroups(rows, 'citta').map((r) => r.name)).toEqual(['Città']);
    // As in Live: every word, in any order.
    expect(filterGroups(rows, 'sport it').map((r) => r.name)).toEqual(['IT | SPORT HD']);
    expect(filterGroups(rows, '  ')).toBe(rows);
  });

  it('shows the account end and the streams it allows', () => {
    const now = Date.UTC(2026, 11, 1);
    expect(accountLine(undefined, now)).toBeUndefined();
    expect(accountLine({}, now)).toBeUndefined();
    expect(accountLine({ expires: now / 1000 + 86400, connections: 1 }, now)).toEqual({
      expires: now / 1000 + 86400,
      expired: false,
      connections: 1,
    });
    expect(accountLine({ expires: now / 1000 - 1 }, now)).toEqual({ expires: now / 1000 - 1, expired: true });
  });

  it('maps language choices to settings', () => {
    expect(audioChoice({ audioLanguages: [] })).toBe('');
    expect(audioPatch('it')).toEqual({ audioLanguages: ['it'] });
    expect(audioPatch('')).toEqual({ audioLanguages: [] });
    expect(textChoice({ textLanguages: 'off' })).toBe('off');
    expect(textChoice({ textLanguages: ['en'] })).toBe('en');
    expect(textPatch('off', { textLanguages: ['en', 'it'] })).toEqual({ textLanguages: 'off' });
    // A second subtitle language: kept when the first changes, dropped when they meet.
    expect(secondChoice({ textLanguages: 'off' })).toBe('');
    expect(secondChoice({ textLanguages: ['it', 'en'] })).toBe('en');
    expect(textPatch('fr', { textLanguages: ['it', 'en'] })).toEqual({ textLanguages: ['fr', 'en'] });
    expect(textPatch('en', { textLanguages: ['it', 'en'] })).toEqual({ textLanguages: ['en'] });
    expect(textPatch('it', { textLanguages: 'off' })).toEqual({ textLanguages: ['it'] });
    expect(secondPatch('en', { textLanguages: ['it'] })).toEqual({ textLanguages: ['it', 'en'] });
    expect(secondPatch('', { textLanguages: ['it', 'en'] })).toEqual({ textLanguages: ['it'] });
    expect(secondPatch('it', { textLanguages: ['it'] })).toEqual({ textLanguages: ['it'] });
    expect(withCurrent(['', 'en'], 'ja')).toEqual(['', 'en', 'ja']);
    expect(withCurrent(['', 'en'], 'en')).toEqual(['', 'en']);
  });

  it("About's sync line: where sources update, none in a build without a sync worker", () => {
    expect(syncLine('worker', strings.en)).toBe('Source updates: in the background');
    expect(syncLine('page', strings.en)).toBe('Source updates: in the page');
    expect(syncLine('worker', strings.it)).toBe('Aggiornamento sorgenti: in background');
    expect(syncLine(undefined, strings.en)).toBeUndefined();
  });
});

describe('the custom row form', () => {
  it('the year choices and their names', () => {
    const y = yearChoices(2026);
    expect(y.map((x) => yearsLabel(x, 'en'))).toEqual([
      '2026',
      '2025',
      '2020s',
      '2010s',
      '2000s',
      '1990s',
      '1980s',
      'Before 1980',
    ]);
    expect(yearsLabel({ from: 2010, to: 2019 }, 'it')).toBe('Anni 2010');
    expect(yearsLabel({ to: 1979 }, 'it')).toBe('Prima del 1980');
  });
  it('defaultRowName in en and it', () => {
    const d: RowDef = {
      kind: 'discover',
      type: 'series',
      genre: 35,
      years: { from: 2020, to: 2029 },
      language: 'ko',
      provider: { id: 8, region: 'IT' },
      sort: 'rated',
    };
    expect(defaultRowName(d, { provider: 'Netflix', genre: 'Comedy' }, 'en')).toBe('Netflix · Comedy · 2020s · Korean');
    expect(defaultRowName(d, { provider: 'Netflix', genre: 'Commedia' }, 'it')).toBe(
      'Netflix · Commedia · Anni 2020 · coreano',
    );
    const bare: RowDef = { kind: 'discover', type: 'series', sort: 'popular' };
    expect(defaultRowName(bare, {}, 'en')).toBe('Most popular series');
    expect(defaultRowName({ ...bare, type: 'movie', sort: 'newest' }, {}, 'it')).toBe('Film più recenti');
    expect(defaultRowName({ kind: 'tmdb', of: 'list', id: 7001 }, { list: 'Mock list' }, 'en')).toBe('Mock list');
    expect(defaultRowName({ kind: 'mdblist', path: 'u/top-watched-movies' }, {}, 'it')).toBe('Top watched movies');
  });
});
