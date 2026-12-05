// Add-on catalogs as Home rows (as ARVIO imports them): each list of an enabled add-on that offers rows becomes a row
// "{list} · {add-on}", after the built-in rows until the user moves it. Its titles are IMDb titles ('imdb:tt…'), opened
// like any other. Only catalog requests (metadata), never a stream; an adult add-on's rows hide with adult content.
import { useEffect, useState } from 'react';
import type { Row, Title } from '@monktv/catalog';
import type { AddonCatalog, CatalogItem, Source } from '@monktv/sources';
import { sources, useAdultShown, useSources } from '../../state';

/** A row id of an add-on's list. */
export const addonRowId = (sourceId: string, key: string): string => `addon:${sourceId}:${key}`;

/** The app's title for an add-on's item. */
export function titleOf(i: CatalogItem): Title {
  const t: Title = { id: `imdb:${i.imdb}`, type: i.type, imdb: i.imdb, name: i.name };
  if (i.poster) t.poster = i.poster;
  if (i.year) t.year = i.year;
  return t;
}

/** Rows made this session, by id and name: Home keeps what it loaded by row id. */
const made = new Map<string, Row>();

/** One list's row. Pages follow the add-on's own `skip` (the titles it already gave). */
export function addonRow(source: Source, c: AddonCatalog): Row {
  const id = addonRowId(source.entry.id, c.key);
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
  const [rows, setRows] = useState<readonly Row[]>(NONE);
  useEffect(() => {
    const listed = entries.filter((e) => e.enabled && e.offers?.rows);
    if (!listed.length) {
      setRows(NONE);
      return undefined;
    }
    let live = true;
    void Promise.all(
      listed.map(async (e) => {
        try {
          const s = await sources.open(e);
          if (!s.catalogs || (!adult && s.adult && (await s.adult()))) return [];
          return (await s.catalogs()).map((c) => addonRow(s, c));
        } catch {
          return [];
        }
      }),
    ).then((all) => {
      if (live) setRows(all.flat());
    });
    return () => {
      live = false;
    };
  }, [entries, adult]);
  return rows;
}

const NONE: readonly Row[] = [];
