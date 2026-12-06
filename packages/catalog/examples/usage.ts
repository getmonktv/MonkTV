// The README's examples, typechecked by `pnpm check` (tests/readmes.test.ts keeps them equal to the README).
import { platform } from '@monktv/platform';
import { CatalogError, createCatalog, findSegments, parseListLink } from '@monktv/catalog';
import type { Catalog, Row, Segment, Title, TitleDetail } from '@monktv/catalog';

// TMDB with a key (the build's or the user's), else Cinemeta. A store keeps Home's first pages between runs.
export const catalog: Catalog = createCatalog({
  tmdbKey: undefined, // a TMDB key: never logged, never in a commit
  language: 'en-US',
  store: {
    load: () => platform.kv.get('catalog:rows'),
    save: (value) => void platform.kv.set('catalog:rows', value),
  },
});

// Home's rows: synchronous, each loads its pages lazily.
export async function home(signal: AbortSignal): Promise<Title[][]> {
  await catalog.ready();
  const rows: Row[] = catalog.rows();
  return Promise.all(rows.slice(0, 3).map((row) => row.cached() ?? row.load(1, signal)));
}

// A title page: details (cast, seasons, trailers…), then a season's episodes.
export async function details(signal: AbortSignal): Promise<TitleDetail> {
  const series = await catalog.title('tmdb:tv:1399', signal);
  const episodes = await catalog.episodes(series.id, 1, signal);
  console.log(series.name, series.seasons?.length, episodes[0]?.name);
  return series;
}

// Search titles and people with one request.
export async function search(text: string, signal: AbortSignal): Promise<void> {
  const [titles, people] = await Promise.all([catalog.search(text, signal), catalog.searchPeople(text, signal)]);
  console.log(
    titles.length,
    people.map((p) => p.name),
  );
}

// A row from a pasted link (no request), checked with its first page. 404: no such page, or a private list.
export async function userRow(link: string, signal: AbortSignal): Promise<Row | undefined> {
  const parsed = parseListLink(link);
  if (!parsed || !('def' in parsed) || !catalog.supports(parsed.def.kind)) return undefined;
  try {
    const { name } = await catalog.preview(parsed.def, signal);
    console.log(name);
  } catch (e) {
    if (e instanceof CatalogError && e.status === 404) return undefined;
    throw e;
  }
  return catalog.customRow('my-row', parsed.def);
}

// Intro, recap and credits of an episode: public ids only. Never rejects.
export const skips = (signal: AbortSignal): Promise<Segment[]> =>
  findSegments({ type: 'series', tmdb: 1399, season: 1, episode: 1 }, signal);
