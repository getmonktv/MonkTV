// What Home and Movies / Series share: the billboard's hero, Play, and rows of fixed heights windowed by hand that the
// remote keeps at the top of the view.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { LayoutChangeEvent, ScrollViewInstance } from 'react-native';
import type { Catalog, Title, TitleDetail } from '@monktv/catalog';
import { useStrings } from '../../i18n';
import { nav, useLatest } from '../../nav';
import { player, playStrings } from '../../play';
import { platform } from '../../platform';
import { canPlay, rememberHero, sources, type ContinueEntry } from '../../state';
import { episodeLabel } from '../../shell/continue';
import { showTitle } from '../../shell/screen';
import { atRest, focusScrolls, glides, keyRest, motion, noteScroll, toast } from '../../ui';
import { mountedRows } from './model';
import { strings } from './strings';

/** The billboard's hero: on a phone the page swiped to, on a wide screen the title focused at rest (`rest`; a button's
 *  focus `hold`s it), else the visit's pick (the first page), else `fallback`; none when `off`. Its detail (logo,
 *  runtime) follows; on a phone the next page's too, so a swipe shows it at once. */
export function useHero(
  catalog: Catalog,
  stacked: boolean,
  pages: readonly Title[] | undefined,
  saved: Title | undefined,
  fallback?: Title,
  off = false,
) {
  const pick = off ? undefined : pages?.[0];
  useEffect(() => {
    if (pick) rememberHero(pick.id);
  }, [pick]);
  const [page, setPage] = useState(() => Math.max(0, pages && saved ? pages.findIndex((x) => x.id === saved.id) : 0));
  const [picked, setPicked] = useState<Title | undefined>(stacked ? undefined : saved);
  const hero = off ? undefined : ((stacked ? pages?.[Math.min(page, pages.length - 1)] : (picked ?? pick)) ?? fallback);
  const heroNow = useLatest(hero);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = useCallback(() => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  useEffect(() => hold, [hold]);
  const rest = useCallback(
    (title: Title) => {
      if (stacked) return;
      hold();
      timer.current = setTimeout(() => {
        timer.current = undefined;
        setPicked(title);
      }, motion.billboardRestMs);
    },
    [hold, stacked],
  );
  const [detail, setDetail] = useState<TitleDetail | undefined>();
  const details = useRef(new Map<string, TitleDetail>());
  const heroId = hero?.id;
  const nextId = stacked ? pages?.[page + 1]?.id : undefined;
  useEffect(() => {
    if (heroId && details.current.has(heroId)) setDetail(details.current.get(heroId));
    const want = [heroId, nextId].filter((id): id is string => !!id && !details.current.has(id));
    if (!want.length) return undefined;
    const ctl = new AbortController();
    for (const id of want)
      catalog.title(id, ctl.signal).then(
        (d) => {
          details.current.set(id, d);
          if (!ctl.signal.aborted && id === heroNow.current?.id) setDetail(d);
        },
        () => undefined,
      );
    return () => ctl.abort();
  }, [heroId, nextId, catalog]);
  const known = detail && detail.id === heroId ? detail : undefined;
  // The logo of the hero's title, for its card when opened (TV: the hero follows the focused title).
  const logo = useMemo(() => (known ? { id: known.id, uri: known.logo } : undefined), [known]);
  return { hero, heroNow, page, setPage, rest, hold, detail, known, details, logo };
}

/** Rows of fixed heights (`tops`: where each starts, then where the last ends) under the page's lead (a phone's
 *  billboard, measured by `onLead`). `rested`: the rows in view once the view rested (keys: after the key rest, so a
 *  held key mounts and loads nothing; touch: at once, one commit per row crossed); `mounted`: the rows that draw their
 *  cards. The remote's row stays at the top of the rows, also when a row above it appears or goes, until a wheel or a
 *  finger scrolls; Up and Down go to the next row that can take the focus, by order. */
export function useRowWindow(
  blocks: readonly { id: string; items: readonly unknown[] | undefined }[],
  tops: readonly number[],
  viewH: number,
  stacked: boolean,
  savedRow: string | undefined,
) {
  const scroll = useRef<ScrollViewInstance>(null);
  const y = useRef(0);
  const leadH = useRef(0);
  const lead = useCallback(() => (stacked ? leadH.current : 0), [stacked]);
  const [seen, setSeen] = useState({ from: 0, to: 0 });
  const [rested, setRested] = useState(seen);
  const look = useCallback(() => {
    const at = y.current - lead();
    let from = 0,
      to = 0;
    for (let i = 0; i < tops.length - 1; i++) {
      if (tops[i + 1]! <= at) from = i + 1;
      if (tops[i]! < at + viewH) to = i;
    }
    const same = (x: { from: number; to: number }) => (x.from === from && x.to === to ? x : { from, to });
    setSeen(same);
    if (keyRest.getState().resting) setRested(same);
  }, [tops, viewH, lead]);
  useLayoutEffect(look, [look]);
  useLayoutEffect(() => atRest(() => setRested((r) => (r.from === seen.from && r.to === seen.to ? r : seen))), [seen]);
  const ids = useMemo(() => blocks.map((b) => b.id), [blocks]);
  const [focusedRow, setFocusedRow] = useState(savedRow);
  const focusedAt = focusedRow ? ids.indexOf(focusedRow) : -1;
  const mounted = useMemo(
    () => mountedRows((i) => !!blocks[i]?.items?.length, blocks.length, seen, rested, focusedAt, !platform.isTV),
    [blocks, seen, rested, focusedAt],
  );
  const now = useLatest({ blocks, mounted });

  const followed = useRef(savedRow ? { row: savedRow, at: Date.now() } : undefined);
  const follow = useCallback(
    (row: string, glide = false) => {
      const i = ids.indexOf(row);
      if (i < 0) return;
      const from = followed.current ? ids.indexOf(followed.current.row) : -1;
      followed.current = { row, at: Date.now() };
      y.current = tops[i]! + lead();
      // A move of 4 rows or fewer glides, a longer one or a layout change goes at once.
      scroll.current?.scrollTo({ y: y.current, animated: glide && glides() && from >= 0 && Math.abs(i - from) <= 4 });
      // The rows in view change in this render, not in the one the scroll event would bring.
      look();
    },
    [ids, tops, lead, look],
  );
  useLayoutEffect(() => {
    if (followed.current) follow(followed.current.row);
  }, [follow]);
  const onScroll = useCallback(
    (e: { nativeEvent: { contentOffset: { y: number } } }) => {
      y.current = e.nativeEvent.contentOffset.y;
      noteScroll();
      if (followed.current && Date.now() - followed.current.at > 300) followed.current = undefined;
      look();
    },
    [look],
  );
  const onLead = useCallback(
    (e: LayoutChangeEvent) => {
      leadH.current = e.nativeEvent.layout.height;
      look();
    },
    [look],
  );
  // A card took the focus: its row is the focused one; the page scrolls once per row change, only where a focus may
  // move it (a TV, a key): a finger scrolls by itself.
  const rowNow = useRef(focusedRow);
  const followNow = useLatest(follow);
  const focusRow = useCallback((row: string) => {
    if (rowNow.current === row && followed.current) return;
    rowNow.current = row;
    setFocusedRow(row);
    if (focusScrolls()) followNow.current(row, true);
  }, []);
  const nextRow = useCallback((dir: string, from: string) => {
    if (dir !== 'up' && dir !== 'down') return undefined;
    const step = dir === 'down' ? 1 : -1;
    const { blocks: bs, mounted: m } = now.current;
    for (let i = bs.findIndex((b) => `row-${b.id}` === from) + step; i >= 0 && i < bs.length; i += step)
      if (m.has(i) && bs[i]!.items?.length) return `row-${bs[i]!.id}`;
    // Up from the first row: the billboard.
    return undefined;
  }, []);
  return { scroll, ids, rested, mounted, focusedRow, onScroll, onLead, focusRow, nextRow };
}

/** Plays a title in the player, `leave`ing the page first: a Continue watching entry from where it stopped (a next
 *  episode from its start, on the finished one's source and release group first, as Up Next), else from its start (a
 *  series' S1 E1). Without a source that can play, it says so. */
export function useStartTitle(leave: () => void) {
  const pt = useStrings(playStrings);
  return useCallback(
    (title: Title, e: ContinueEntry | undefined, fromStart: boolean | undefined = e?.upNext) => {
      if (!sources.getState().entries.some(canPlay)) {
        toast(pt.toasts['no-sources'] ?? pt.toasts.unknown, 'still');
        return;
      }
      leave();
      nav.push('player');
      const ep = e
        ? e.season !== undefined
          ? { season: e.season, episode: e.episode }
          : undefined
        : title.type === 'series'
          ? { season: 1, episode: 1 }
          : undefined;
      const prefer = e?.upNext && e.last ? { sourceId: e.last.sourceId, group: e.last.group } : undefined;
      void player.playTitle(title, ep, prefer, fromStart);
    },
    [leave, pt],
  );
}

/** What the billboard's Play says ("Play", "Resume", "Resume S2 E5"; a next episode "Play S1 E2"), and the episode's code
 *  alone, which a phone draws beside the Play glyph. */
export function usePlayLabel(e: ContinueEntry | undefined): { label: string; code?: string } {
  const t = useStrings(strings);
  const code = e && episodeLabel(e);
  const next = e?.upNext;
  // One object while it says the same: the billboard is memoized.
  return useMemo(
    () =>
      code
        ? { label: (next ? t.playEp : t.resumeEp).replace('{ep}', code), code }
        : { label: next === undefined ? t.play : t.resume },
    [code, next, t],
  );
}

/** The billboard's Play (the hero, from where Continue watching stopped) and Info (its title page), `leave`ing the
 *  page first. */
export function useBillboardActions(
  heroNow: RefObject<Title | undefined>,
  details: RefObject<ReadonlyMap<string, TitleDetail>>,
  latest: RefObject<{ readonly cont: readonly ContinueEntry[] }>,
  leave: () => void,
) {
  const startTitle = useStartTitle(leave);
  const onPlay = useCallback(() => {
    const h = heroNow.current;
    if (!h) return;
    startTitle(
      details.current.get(h.id) ?? h,
      latest.current.cont.find((x) => x.title?.id === h.id),
    );
  }, [startTitle]);
  const onInfo = useCallback(() => {
    const h = heroNow.current;
    if (!h) return;
    leave();
    showTitle(h);
  }, [leave]);
  return { onPlay, onInfo };
}
