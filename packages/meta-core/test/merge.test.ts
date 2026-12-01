import { describe, expect, it } from 'vitest';
import { mergeMeta } from '../src/index';
import type { MetaRecord } from '../src/index';
import type { MovieDetail, SeriesDetail } from '@monktv/source-core';

const provider: MovieDetail = {
  ref: { source: 'src_x', kind: 'movie', rid: 7 }, plot: 'Trama italiana del fornitore.', cast: ['Attore Uno', 'Attore Due'],
  director: 'Regista', genres: ['Dramma'], runtimeSec: 7260, backdrops: ['http://cdn.example.test/b.jpg'], trailerYt: 'provYt', tmdb: 603,
  released: '1999-03-31',
};
const tmdb: Partial<MetaRecord> = {
  id: 'tmdb:movie:603', lang: 'it', title: 'Matrix', overview: 'Trama TMDB in italiano.', year: 1999, runtimeMin: 136, genres: ['Azione'],
  cast: [{ name: 'Keanu Reeves', role: 'Neo', photo: { host: 'tmdb', path: '/k.jpg' } }], director: ['Lana Wachowski'],
  poster: { host: 'tmdb', path: '/p.jpg' }, backdrop: { host: 'tmdb', path: '/b.jpg' }, logo: { host: 'tmdb', path: '/l.png' },
  ratings: { tmdb: 8.2 }, trailerYt: 'tmdbYt', imdb: 'tt0133093', tmdb: 603,
};
const cinemeta: Partial<MetaRecord> = {
  id: 'imdb:tt0133093', lang: 'en', title: 'The Matrix', overview: 'English plot.', cast: [{ name: 'Keanu Reeves' }], ratings: { imdb: 8.7 },
  logo: { host: 'metahub', path: 'https://images.metahub.space/logo/medium/tt0133093/img' }, imdb: 'tt0133093',
};

describe('mergeMeta precedence', () => {
  it('first layer of the order that answers wins per field, with sources', () => {
    const v = mergeMeta(provider, [tmdb, cinemeta], { order: ['provider', 'tmdb', 'cinemeta'], preferProviderPlotWhenLang: '' });
    expect(v.overview).toBe(provider.plot);
    expect(v.sources.plot).toBe('provider');
    expect(v.cast).toEqual([{ name: 'Attore Uno' }, { name: 'Attore Due' }]);
    expect(v.sources.cast).toBe('provider');
    expect(v.title).toBe('Matrix');
    expect(v.sources.title).toBe('tmdb');
    expect(v.poster).toEqual({ host: 'tmdb', path: '/p.jpg' });
    expect(v.backdrop).toEqual({ host: 'provider', path: 'http://cdn.example.test/b.jpg' });
    expect(v.sources.images).toBe('tmdb'); // poster decides the reported layer
    expect(v.logo).toEqual(tmdb.logo);
    expect(v.ratings).toEqual({ imdb: 8.7, tmdb: 8.2 });
    expect(v.sources['ratings.imdb']).toBe('cinemeta');
    expect(v.sources['ratings.tmdb']).toBe('tmdb');
    expect(v.trailerYt).toBe('provYt');
    expect(v.runtimeMin).toBe(121);
    expect(v.director).toEqual(['Regista']);
    expect(v.id).toBe('tmdb:movie:603');
  });

  it('records first: TMDB fills everything it has, Cinemeta only the rest', () => {
    const v = mergeMeta(provider, [tmdb, cinemeta], { order: ['tmdb', 'cinemeta', 'provider'], preferProviderPlotWhenLang: '' });
    expect(v.overview).toBe('Trama TMDB in italiano.');
    expect(v.lang).toBe('it');
    expect(v.sources.plot).toBe('tmdb');
    expect(v.cast?.[0]?.role).toBe('Neo');
    expect(v.genres).toEqual(['Azione']);
    expect(v.sources.genres).toBe('tmdb');
    expect(v.ratings?.imdb).toBe(8.7);
  });

  it('the provider plot wins when it is in the user language, whatever the order', () => {
    const v = mergeMeta(provider, [cinemeta, tmdb], { order: ['cinemeta', 'tmdb', 'provider'], preferProviderPlotWhenLang: 'it' });
    expect(v.overview).toBe(provider.plot);
    expect(v.sources.plot).toBe('provider');
    expect(v.lang).toBe('it');
    // Without a provider plot the order applies again.
    const noPlot = mergeMeta({ ...provider, plot: undefined } as MovieDetail, [cinemeta, tmdb], { order: ['cinemeta', 'tmdb', 'provider'], preferProviderPlotWhenLang: 'it' });
    expect(noPlot.overview).toBe('English plot.');
    expect(noPlot.lang).toBe('en');
    expect(noPlot.sources.plot).toBe('cinemeta');
  });

  it('empty values do not answer; ids fall back to the provider TMDB id', () => {
    const series: SeriesDetail = { ref: { source: 'src_x', kind: 'series', rid: 9 }, plot: '', cast: [], seasons: [], episodes: [], tmdb: 1399 };
    const v = mergeMeta(series, [{ title: '', overview: 'P', genres: [] }], { order: ['provider', 'cinemeta'], preferProviderPlotWhenLang: 'it' });
    expect(v.overview).toBe('P');
    expect(v.sources.plot).toBe('cinemeta');
    expect(v.title).toBeUndefined();
    expect(v.genres).toBeUndefined();
    expect(v.id).toBe('tmdb:tv:1399');
    expect(v.sources.title).toBeUndefined();
  });

  it('layers: an order without provider, a repeated provider, fewer records than names', () => {
    const rec = (n: string, fields: Partial<MetaRecord>): Partial<MetaRecord> => ({ title: n, ...fields });
    const a = rec('a', { genres: ['a'], year: 1 }), b = rec('b', { genres: ['b'], overview: 'b', imdb: 'tt1' }), c = rec('c', { overview: 'c', cast: [{ name: 'c' }] });
    const merged = (order: string[], records: Partial<MetaRecord>[]) => {
      const v = mergeMeta(provider, records, { order, preferProviderPlotWhenLang: '' });
      return [v.sources.title, v.sources.genres, v.sources.plot, v.sources.cast];
    };
    // Without 'provider' in the order the provider is the last layer, after unnamed records.
    expect(merged(['x', 'y'], [a, b, c])).toEqual(['x', 'x', 'y', 'record2']);
    expect(merged([], [c])).toEqual(['record0', 'provider', 'record0', 'record0']);
    expect(merged(['x'], [])).toEqual([undefined, 'provider', 'provider', 'provider']);
    // Only the first 'provider' counts; later ones do not shift the record names.
    expect(merged(['x', 'provider', 'provider', 'y', 'provider'], [rec('a', {}), b, c])).toEqual(['x', 'provider', 'provider', 'provider']);
    expect(merged(['x', 'y', 'provider', 'provider', 'z'], [rec('', {}), rec('b', {}), c])).toEqual(['y', 'provider', 'provider', 'provider']);
    // Fewer records than names: the missing ones are skipped, the provider keeps its place after the others.
    expect(merged(['x', 'y', 'z', 'provider'], [c])).toEqual(['x', 'provider', 'x', 'x']);
    expect(merged(['x', 'provider', 'y'], [a])).toEqual(['x', 'x', 'provider', 'provider']);
    // Extra records follow every named layer.
    expect(merged(['x', 'provider'], [rec('', {}), b, c])).toEqual(['record1', 'provider', 'provider', 'provider']);
  });

  it('records beyond the named order follow, named by their id space; episodes merge from records', () => {
    const eps = [{ season: 1, ep: 1, title: 'Pilot' }];
    const v = mergeMeta(provider, [{ id: 'imdb:tt1', episodes: eps }], { order: ['provider'], preferProviderPlotWhenLang: '' });
    expect(v.episodes).toEqual(eps);
    expect(v.sources.episodes).toBe('imdb');
  });
});
