// Add-on catalogs as Home rows: each list of an enabled add-on that offers rows becomes a row
// "{list} · {add-on}", after the built-in rows until the user moves it. Its titles are IMDb titles ('imdb:tt…'), opened
// like any other, or the add-on's own ('addon:…', state/addon-titles.ts). Only catalog requests (metadata), never a
// stream; an adult add-on's rows hide with adult content (the sources store's openAll leaves it out).
import { useEffect, useState } from 'react';
import type { Row, Title } from '@monktv/catalog';
import type { AddonCatalog, CatalogItem, Source, SourceEntry } from '@monktv/sources';
import { sources, useAdultShown, useSources } from '../../state';
import { addonTitleId } from '../../state/addon-titles';

/** The app's title for an add-on's item: an IMDb title, or one of the add-on's own. */
export const titleOf = (i: CatalogItem): Title => ({
  id: i.own ? addonTitleId(i.own) : `imdb:${i.imdb}`,
  type: i.type,
  ...(i.imdb ? { imdb: i.imdb } : {}),
  name: i.name,
  poster: i.poster,
  year: i.year || undefined,
});

/** A search's titles from add-ons, at most. */
const MAX_FOUND = 40;

/** Each opened source's rows, by its lists' keys: the same row while the source is the same. An add-on replaced or
 *  updated is another source with new rows, so Home drops what the old ones loaded (`fromTheseRows`). */
const made = new WeakMap<Source, Map<string, Row>>();
/** The last answer, by the entries and adult setting it was for: Back to Home shows the add-on rows at once. */
let last: { entries: readonly SourceEntry[]; adult: boolean; rows: readonly Row[] } | undefined;

/** One list's row. Pages follow the add-on's own `skip` (the titles it already gave). */
function addonRow(source: Source, c: AddonCatalog): Row {
  let rows = made.get(source);
  if (!rows) made.set(source, (rows = new Map()));
  const old = rows.get(c.key);
  if (old) return old;
  const counts: number[] = [];
  const row: Row = {
    id: `addon:${source.entry.id}:${c.key}`,
    title: `${c.name} · ${source.entry.name}`,
    style: 'poster',
    async load(page, signal) {
      if (!source.catalog || (page > 1 && !counts[page - 2])) return [];
      const skip = counts.slice(0, page - 1).reduce((a, b) => a + b, 0);
      const items = await source.catalog(c.key, skip, signal);
      counts[page - 1] = items.length;
      return items.map(titleOf);
    },
    cached: () => undefined,
  };
  rows.set(c.key, row);
  return row;
}

/** The add-ons' own titles their searches find (their lists that take a search), in the sources' order, each once.
 *  The IMDb titles they find are the catalog's search's already. */
export async function searchAddons(query: string, signal: AbortSignal): Promise<Title[]> {
  const open = await sources.openAll(sources.getState().entries.filter((e) => e.enabled));
  const found = await Promise.all(open.map((s) => (s.search ? s.search(query, signal).catch(() => []) : [])));
  const byId = new Map<string, Title>();
  for (const item of found.flat()) {
    const t = item.own && titleOf(item);
    if (t && !byId.has(t.id)) byId.set(t.id, t);
  }
  return Array.from(byId.values()).slice(0, MAX_FOUND);
}

/** The rows of every enabled add-on that offers lists, in the sources' order. */
export function useAddonRows(): readonly Row[] {
  const entries = useSources((s) => s.entries);
  const adult = useAdultShown();
  const [rows, setRows] = useState(() => (last && last.entries === entries && last.adult === adult ? last.rows : NONE));
  useEffect(() => {
    const answer = (list: readonly Row[]): void => {
      last = { entries, adult, rows: list };
      setRows((old) => (old.length === list.length && old.every((r, i) => r === list[i]) ? old : list));
    };
    const listed = entries.filter((e) => e.enabled && e.offers?.rows);
    if (!listed.length) {
      answer(NONE);
      return undefined;
    }
    let live = true;
    void sources
      .openAll(listed)
      .then((open) =>
        Promise.all(
          open.map((s) =>
            s.catalogs
              ? s
                  .catalogs()
                  .then((cs) => cs.map((c) => addonRow(s, c)))
                  .catch(() => NONE)
              : NONE,
          ),
        ),
      )
      .then((all) => {
        if (live) answer(all.flat());
      });
    return () => {
      live = false;
    };
  }, [entries, adult]);
  return rows;
}

const NONE: readonly Row[] = [];
