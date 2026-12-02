// Home: the billboard (the focused title, after 420 ms of rest), Continue watching, favourite channels, then the
// catalog's rows. Works with no source. Rows have fixed heights and are windowed by hand: only rows near the view or the
// focus mount their cards, rows load when they first mount, and images wait for the view to rest.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import type { Row as CatalogRow, Title, TitleDetail } from '@monktv/catalog';
import type { Channel } from '@monktv/sources';
import { useLang, useStrings } from '../../i18n';
import { rowTitle } from '../../i18n/rows';
import { nav, type Params } from '../../nav';
import { player, playStrings, type Zap } from '../../play';
import { platform } from '../../platform';
import { openTitle, sources, useCatalog, user, useUser, type UserEntry } from '../../state';
import {
  FocusGroup,
  Row,
  atRest,
  cardSize,
  Text,
  getCurrentFocusKey,
  motion,
  rowHeight,
  toast,
  type CardItem,
  type CardShape,
} from '../../ui';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { Billboard, BillboardArt } from './Billboard';
import { cachedRows, loadedRows, mountedRows, type RowData } from './model';
import { strings } from './strings';

const ROW_LIMIT = 20;
const MAX_PAGES = 3;

interface HomeSaved {
  focus?: string;
  row?: string;
  pos?: number;
  hero?: Title;
}

interface Block {
  id: string;
  kind: 'continue' | 'favs' | 'catalog';
  title: string;
  shape: CardShape;
  /** Undefined while loading. */
  items: readonly CardItem[] | undefined;
  row?: CatalogRow;
}

const episodeLabel = (pattern: string, e: UserEntry): string | undefined =>
  e.season !== undefined && e.episode !== undefined
    ? pattern.replace('{s}', String(e.season)).replace('{e}', String(e.episode))
    : undefined;

export default function Home({ saved, save }: ScreenProps<Params, HomeSaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const pt = useStrings(playStrings);
  const lang = useLang();
  const catalog = useCatalog();
  const entries = useUser((s) => s.entries);
  const cont = useMemo(() => user.continueWatching(), [entries]);
  const favs = useMemo(() => user.favouriteChannels(), [entries]);
  const catRows = useMemo(() => catalog.rows(), [catalog]);

  // ── Catalog rows: loaded when first mounted, more pages near their end ──
  const [state, setState] = useState(() => ({ catalog, rows: cachedRows(catalog) }));
  const data = state.catalog === catalog ? state.rows : cachedRows(catalog);
  const dataNow = useRef(data);
  dataNow.current = data;
  const setData = useCallback(
    (f: (d: Readonly<Record<string, RowData>>) => Readonly<Record<string, RowData>>) => {
      setState((s) => {
        const rows = f(s.catalog === catalog ? s.rows : cachedRows(catalog));
        loadedRows.set(catalog, rows);
        return { catalog, rows };
      });
    },
    [catalog],
  );
  const loading = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const map = loading.current;
    return () => {
      map.forEach((c) => c.abort());
      map.clear();
    };
  }, [catalog]);
  const loadRow = useCallback(
    (row: CatalogRow, more: boolean) => {
      const cur = dataNow.current[row.id];
      if (loading.current.has(row.id) || (cur && (!more || cur.done || cur.page >= MAX_PAGES))) return;
      const page = cur ? cur.page + 1 : 1;
      const ctl = new AbortController();
      loading.current.set(row.id, ctl);
      row.load(page, ctl.signal).then(
        (titles) => {
          if (ctl.signal.aborted) return;
          loading.current.delete(row.id);
          setData((d) => {
            const old = d[row.id];
            const ids = new Set(old ? old.titles.map((x) => x.id) : []);
            const add = titles.filter((x) => !ids.has(x.id));
            return {
              ...d,
              [row.id]: {
                titles: old ? old.titles.concat(add) : add,
                page,
                done: !add.length || row.style === 'top10',
              },
            };
          });
        },
        () => {
          if (ctl.signal.aborted) return;
          loading.current.delete(row.id);
          // A row that fails goes away; one that already has titles keeps them.
          setData((d) => ({
            ...d,
            [row.id]: { titles: d[row.id]?.titles ?? [], page, done: true, failed: !d[row.id]?.titles.length },
          }));
        },
      );
    },
    [setData],
  );

  // ── Blocks ──
  const cards = useRef(new WeakMap<Title[], CardItem[]>());
  const contItems = useMemo(
    () =>
      cont.map((e): CardItem => {
        const item: CardItem = { id: e.key, title: e.title!.name };
        const image = e.title!.backdrop ?? e.title!.poster;
        if (image) item.image = image;
        const sub = episodeLabel(t.episode, e);
        if (sub) item.sub = sub;
        if (e.duration && e.position) item.progress = e.position / e.duration;
        return item;
      }),
    [cont, t],
  );
  const favItems = useMemo(
    () =>
      favs.map((e): CardItem => {
        const item: CardItem = { id: e.key, title: e.channel!.name, logo: true, badge: t.live };
        if (e.channel!.logo) item.image = e.channel!.logo;
        return item;
      }),
    [favs, t],
  );
  const blocks = useMemo(() => {
    const out: Block[] = [];
    if (contItems.length)
      out.push({ id: 'continue', kind: 'continue', title: t.continueWatching, shape: 'wide', items: contItems });
    if (favItems.length)
      out.push({ id: 'favs', kind: 'favs', title: t.favouriteChannels, shape: 'wide', items: favItems });
    for (const row of catRows) {
      if (out.length >= ROW_LIMIT) break;
      const d = data[row.id];
      if (d && d.done && !d.titles.length) continue;
      let items: CardItem[] | undefined;
      if (d) {
        items = cards.current.get(d.titles);
        if (!items) {
          items = d.titles.map((x) =>
            x.poster ? { id: x.id, title: x.name, image: x.poster } : { id: x.id, title: x.name },
          );
          cards.current.set(d.titles, items);
        }
      }
      out.push({
        id: row.id,
        kind: 'catalog',
        row,
        title: rowTitle(row, lang),
        shape: row.style === 'top10' ? 'top10' : 'poster',
        items,
      });
    }
    return out;
  }, [contItems, favItems, catRows, data, lang, t]);
  const failed =
    catRows.length > 0 &&
    catRows.every((r) => {
      const d = data[r.id];
      return d && d.done && !d.titles.length;
    });

  // ── Windowing ──
  const ids = useMemo(() => blocks.map((b) => b.id), [blocks]);
  const tops = useMemo(() => {
    const out = [0];
    for (const b of blocks) out.push(out[out.length - 1]! + rowHeight(u, b.shape));
    return out;
  }, [blocks, u]);
  const viewH = u.stacked ? u.height : u.height - u.billboard;
  const scroll = useRef<ScrollViewInstance>(null);
  const y = useRef(0);
  const heroH = useRef(0);
  const [seen, setSeen] = useState({ from: 0, to: 0 });
  const look = useCallback(() => {
    const at = y.current - (u.stacked ? heroH.current : 0);
    let from = 0,
      to = 0;
    for (let i = 0; i < tops.length - 1; i++) {
      if (tops[i + 1]! <= at) from = i + 1;
      if (tops[i]! < at + viewH) to = i;
    }
    setSeen((x) => (x.from === from && x.to === to ? x : { from, to }));
  }, [tops, viewH, u.stacked]);
  useLayoutEffect(look, [look]);
  // The view once it has rested: images, and the rows just beyond it, follow it. Keys: 120 ms after the last key (a
  // held key mounts and loads nothing). Touch: at once, before the paint (one render per row crossed, not per event).
  const [rested, setRested] = useState(seen);
  useLayoutEffect(() => atRest(() => setRested((r) => (r.from === seen.from && r.to === seen.to ? r : seen))), [seen]);
  const [focusedRow, setFocusedRow] = useState<string | undefined>(saved?.row);
  const focusedAt = focusedRow ? ids.indexOf(focusedRow) : -1;
  const mounted = useMemo(
    () => mountedRows((i) => !!blocks[i]?.items?.length, blocks.length, seen, rested, focusedAt, !platform.isTV),
    [blocks, seen, rested, focusedAt],
  );
  const mountedNow = useRef(mounted);
  mountedNow.current = mounted;
  // Rows load when they mount, and the next three below the rested view load their data ahead of their cards (from
  // the device's store on a warm start).
  useEffect(() => {
    const want = (i: number): void => {
      const b = blocks[i];
      if (b && b.row && !b.items) loadRow(b.row, false);
    };
    mounted.forEach(want);
    for (let i = rested.to + 1; i <= rested.to + 3; i++) want(i);
  }, [mounted, rested, blocks, loadRow]);
  // The first posters of the two rows below the image window (one row of four on a slow device), while the keys rest:
  // rows that arrive during a held key wait for it.
  const imagesTo = rested.to + (platform.isTV ? 1 : 2);
  useEffect(() => {
    const per = platform.lowEnd ? 4 : Math.ceil(u.width / cardSize(u, 'poster').width) + 1;
    const urls: string[] = [];
    const last = Math.min(blocks.length - 1, imagesTo + (platform.lowEnd ? 1 : 2));
    for (let i = imagesTo + 1; i <= last; i++)
      for (const c of (blocks[i]!.items ?? []).slice(0, per)) if (c.image) urls.push(c.image);
    return urls.length ? atRest(() => platform.prefetchImages(urls)) : undefined;
  }, [imagesTo, blocks, u]);

  // The remote keeps its row at the top of the rows, also when a row above appears or goes; a wheel or a finger takes over.
  const followed = useRef<{ row: string; at: number } | undefined>(
    saved?.row ? { row: saved.row, at: Date.now() } : undefined,
  );
  const follow = useCallback(
    (row: string) => {
      const i = ids.indexOf(row);
      if (i < 0) return;
      followed.current = { row, at: Date.now() };
      y.current = tops[i]! + (u.stacked ? heroH.current : 0);
      scroll.current?.scrollTo({ y: y.current, animated: false });
      // The rows in view change in this render, not in the one the scroll event would bring.
      look();
    },
    [ids, tops, u.stacked, look],
  );
  useLayoutEffect(() => {
    if (followed.current) follow(followed.current.row);
  }, [follow]);
  const onScroll = useCallback(
    (e: { nativeEvent: { contentOffset: { y: number } } }) => {
      y.current = e.nativeEvent.contentOffset.y;
      if (followed.current && Date.now() - followed.current.at > 300) followed.current = undefined;
      look();
    },
    [look],
  );

  // ── Billboard ──
  const [picked, setPicked] = useState<Title | undefined>(saved?.hero);
  const first = useMemo(() => {
    for (const b of blocks) {
      if (b.kind === 'catalog' && b.row) {
        const d = data[b.row.id];
        if (d && d.titles[0]) return d.titles[0];
      }
    }
    return cont[0]?.title;
  }, [blocks, data, cont]);
  const hero = picked ?? first;
  const heroNow = useRef(hero);
  heroNow.current = hero;
  const restTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = useCallback(() => {
    if (restTimer.current !== undefined) clearTimeout(restTimer.current);
    restTimer.current = undefined;
  }, []);
  useEffect(() => hold, [hold]);
  const rest = useCallback(
    (title: Title) => {
      hold();
      restTimer.current = setTimeout(() => {
        restTimer.current = undefined;
        setPicked(title);
      }, motion.billboardRestMs);
    },
    [hold],
  );
  const [detail, setDetail] = useState<TitleDetail | undefined>();
  const details = useRef(new Map<string, TitleDetail>());
  const heroId = hero?.id;
  useEffect(() => {
    if (!heroId) return undefined;
    const known = details.current.get(heroId);
    if (known) {
      setDetail(known);
      return undefined;
    }
    const ctl = new AbortController();
    catalog.title(heroId, ctl.signal).then(
      (d) => {
        details.current.set(heroId, d);
        if (!ctl.signal.aborted) setDetail(d);
      },
      () => undefined,
    );
    return () => ctl.abort();
  }, [heroId, catalog]);

  // ── Actions ──
  const latest = useRef({ blocks, data, cont, favs });
  latest.current = { blocks, data, cont, favs };
  const place = useRef<{ row?: string; pos?: number }>({});
  const leave = useCallback(() => {
    const focus = getCurrentFocusKey();
    save({ ...(focus ? { focus } : {}), ...place.current, ...(heroNow.current ? { hero: heroNow.current } : {}) });
  }, [save]);
  const startTitle = useCallback(
    (title: Title, ep?: { season?: number; episode?: number }) => {
      if (!sources.getState().entries.some((e) => e.enabled)) {
        toast(pt['no-sources']);
        return;
      }
      leave();
      nav.push('player');
      void player.playTitle(title, ep);
    },
    [leave, pt],
  );
  const titleAt = (rowId: string, pos: number): Title | undefined => {
    const { blocks: bs, data: d, cont: c } = latest.current;
    const b = bs.find((x) => x.id === rowId);
    if (!b) return undefined;
    if (b.kind === 'continue') return c[pos]?.title;
    if (b.kind === 'catalog') return d[rowId]?.titles[pos];
    return undefined;
  };
  const followNow = useRef(follow);
  followNow.current = follow;
  const rowNow = useRef(focusedRow);
  const onFocusItem = useCallback(
    (rowId: string, pos: number) => {
      place.current = { row: rowId, pos };
      // Scroll once per row change.
      if (rowNow.current !== rowId || !followed.current) {
        rowNow.current = rowId;
        setFocusedRow(rowId);
        followNow.current(rowId);
      }
      const title = titleAt(rowId, pos);
      if (title) rest(title);
    },
    [rest],
  );
  const onHoverItem = useCallback(
    (rowId: string, pos: number) => {
      const title = titleAt(rowId, pos);
      if (title) rest(title);
    },
    [rest],
  );
  const onPressItem = useCallback(
    (rowId: string, pos: number) => {
      const { blocks: bs, cont: c, favs: f } = latest.current;
      const b = bs.find((x) => x.id === rowId);
      place.current = { row: rowId, pos };
      if (!b) return;
      if (b.kind === 'continue') {
        const e = c[pos];
        if (e?.title)
          startTitle(e.title, e.season !== undefined ? { season: e.season, episode: e.episode } : undefined);
        return;
      }
      if (b.kind === 'favs') {
        if (!f[pos]?.channel) return;
        // CH± walks this row, in its order; channels of a source that is gone are left out.
        void Promise.all(
          f.map(async (e): Promise<Zap | undefined> => {
            const ch = e.channel!;
            const source = await sources.get(ch.sourceId);
            if (!source) return undefined;
            const channel: Channel = {
              id: ch.id,
              name: ch.name,
              ...(ch.logo ? { logo: ch.logo } : {}),
              ...(ch.number !== undefined ? { number: ch.number } : {}),
            };
            return { source, channel };
          }),
        ).then((row) => {
          const it = row[pos];
          if (!it) {
            toast(t.sourceGone);
            return;
          }
          leave();
          nav.push('player');
          void player.playChannel(it.source, it.channel, { zap: row.filter((z): z is Zap => !!z) });
        });
        return;
      }
      const title = titleAt(rowId, pos);
      if (title) {
        leave();
        openTitle(title);
        nav.push('title', { id: title.id });
      }
    },
    [leave, startTitle, t],
  );
  const onEndReached = useCallback(
    (rowId: string) => {
      const b = latest.current.blocks.find((x) => x.id === rowId);
      if (b?.row) loadRow(b.row, true);
    },
    [loadRow],
  );

  const resumeOf = hero ? cont.find((e) => e.title?.id === hero.id) : undefined;
  const onPlay = useCallback(() => {
    const h = heroNow.current;
    if (!h) return;
    const d = details.current.get(h.id);
    const e = latest.current.cont.find((x) => x.title?.id === h.id);
    const ep =
      e && e.season !== undefined
        ? { season: e.season, episode: e.episode }
        : h.type === 'series'
          ? { season: 1, episode: 1 }
          : undefined;
    startTitle(d ?? h, ep);
  }, [startTitle]);
  const onInfo = useCallback(() => {
    const h = heroNow.current;
    if (h) {
      leave();
      openTitle(h);
      nav.push('title', { id: h.id });
    }
  }, [leave]);

  // ── Focus: the saved card (Back), else Play ──
  useInitialFocus(saved?.focus ?? 'home-play', !!hero);

  // Up and Down go to the next row that can take the focus, by order: no geometry search over the rows.
  const nextRow = useCallback((dir: string, from: string) => {
    if (dir !== 'up' && dir !== 'down') return undefined;
    const step = dir === 'down' ? 1 : -1;
    const { blocks: bs } = latest.current;
    for (let i = bs.findIndex((b) => `row-${b.id}` === from) + step; i >= 0 && i < bs.length; i += step) {
      if (mountedNow.current.has(i) && bs[i]!.items?.length) return `row-${bs[i]!.id}`;
    }
    return undefined;
  }, []);
  const inset = u.gutter;
  const rows = (
    // Wide: room below the last row, so that it too can scroll to the top of the rows.
    <FocusGroup
      focusKey="home-rows"
      next={nextRow}
      style={{
        paddingBottom: u.stacked
          ? frame.bottom + 24
          : Math.max(u.px(48), viewH - (blocks.length ? rowHeight(u, blocks[blocks.length - 1]!.shape) : 0)),
      }}
    >
      {blocks.map((b, i) => (
        <Row
          key={b.id}
          id={b.id}
          focusPrefix={`home-${b.id}`}
          title={b.title}
          shape={b.shape}
          items={b.items}
          inset={inset}
          mounted={mounted.has(i)}
          images={i >= rested.from - 1 && i <= imagesTo}
          {...(saved?.row === b.id && saved.pos ? { minMount: saved.pos } : {})}
          onFocusItem={onFocusItem}
          onPressItem={onPressItem}
          onHoverItem={onHoverItem}
          onEndReached={onEndReached}
        />
      ))}
      {failed ? (
        <Text variant="body" tone="ash" style={{ paddingLeft: inset, paddingRight: u.gutter }}>
          {t.catalogFailed}
        </Text>
      ) : null}
    </FocusGroup>
  );
  const billboard = (
    <Billboard
      title={hero}
      detail={detail}
      frame={frame}
      playLabel={resumeOf ? t.resume : t.play}
      onPlay={onPlay}
      onInfo={onInfo}
      onHold={hold}
    />
  );
  return (
    <View style={{ flex: 1 }} testID="screen-home">
      {u.stacked ? null : (
        <BillboardArt
          uri={(detail && hero && detail.id === hero.id ? detail.backdrop : undefined) ?? hero?.backdrop}
          u={u}
        />
      )}
      {u.stacked ? null : billboard}
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        scrollEventThrottle={64}
        onScroll={onScroll}
        showsVerticalScrollIndicator={false}
      >
        {u.stacked ? (
          <View
            onLayout={(e) => {
              heroH.current = e.nativeEvent.layout.height;
              look();
            }}
          >
            {billboard}
          </View>
        ) : null}
        {rows}
      </ScrollView>
    </View>
  );
}
