// Add-on catalogs as Home rows: each list of an enabled add-on that offers rows becomes a row
// "{list} · {add-on}", after the built-in rows until the user moves it. Its titles are IMDb titles ('imdb:tt…'), opened
// like any other. Only catalog requests (metadata), never a stream; an adult add-on's rows hide with adult content
// (the sources store's openAll leaves it out).
import { useEffect, useState } from 'react';
import type { Row, Title } from '@monktv/catalog';
import type { AddonCatalog, CatalogItem, Source, SourceEntry } from '@monktv/sources';
import { sources, useAdultShown, useSources } from '../../state';

/** The app's title for an add-on's item. */
const titleOf = (i: CatalogItem): Title => ({
  id: `imdb:${i.imdb}`,
  type: i.type,
  imdb: i.imdb,
  name: i.name,
  poster: i.poster,
  year: i.year || undefined,
});

/** Rows made this session, by id and name: Home keeps what it loaded by row id. */
const made = new Map<string, Row>();
/** The last answer, by the entries and adult setting it was for: Back to Home shows the add-on rows at once. */
let last: { entries: readonly SourceEntry[]; adult: boolean; rows: readonly Row[] } | undefined;

/** One list's row. Pages follow the add-on's own `skip` (the titles it already gave). */
function addonRow(source: Source, c: AddonCatalog): Row {
  const id = `addon:${source.entry.id}:${c.key}`;
  const title = `${c.name} · ${source.entry.name}`;
  const key = `${id}\n${title}`;
  const old = made.get(key);
  if (old) return old;
  const counts: number[] = [];
  const row: Row = {
    id,
    title,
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
  made.set(key, row);
  return row;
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
