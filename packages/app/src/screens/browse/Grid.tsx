// A row's whole list (params.grid, a row's View all), as ARVIO's: a poster grid of the type under the row's name,
// loaded a page at a time, of a catalog row (`row`) or the filters of a filtered row (`sort`, `genre`). Filtering is
// the Movies / Series page's own (index.tsx). Back from a title shows the same poster; Back leaves the page.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { MediaType, Title } from '@monktv/catalog';
import { useLang, useStrings } from '../../i18n';
import { rowTitle } from '../../i18n/rows';
import { type Params } from '../../nav';
import { openTitle, useCatalog } from '../../state';
import {
  PageTitle,
  BackButton,
  Button,
  FocusGroup,
  Poster,
  posterOf,
  PosterGrid,
  Pulse,
  Skel,
  Text,
  createListFocus,
  doesFocusableExist,
  setFocus,
  themed,
  type GridCellArgs,
  type Ui,
} from '../../ui';
import { pushFrom, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { shellStrings } from '../../shell/strings';
import { FadeIn } from '../live/parts';
import { discoverRow, rowById, useGenres, useGridList, useLists, useWatched } from './data';
import { filtersOf, posterGrid } from './model';
import { strings } from './strings';

export interface GridSaved {
  pos: number;
}

const CELL = 'browse-cell';
const cellKey = (pos: number): string => `${CELL}-${pos}`;

const layout = themed((u) => ({
  top: u.stacked ? 12 : u.px(56),
  bar: u.stacked ? 52 : u.px(96),
}));

/** A poster of a grid: its rank in a ranked list, a tick once watched. */
export function usePosterCell(cell: number, posterH: number, ranked: boolean, watched: ReadonlySet<string>) {
  return useCallback(
    ({ item, pos, focused }: GridCellArgs<Title>) => (
      <Poster
        name={item.name}
        image={item.poster}
        rank={ranked ? pos + 1 : 0}
        watched={watched.has(item.id)}
        of={item}
        focused={focused}
        width={cell}
        height={posterH}
      />
    ),
    [ranked, cell, posterH, watched],
  );
}

/** A grid's edges on a remote: Left leaves for the menu, the others stay put. */
const stay = (dir: 'up' | 'down' | 'left' | 'right'): boolean => dir !== 'left';

export default function Grid({ params, saved, save }: ScreenProps<Params, GridSaved>): ReactElement {
  const type: MediaType = params.type === 'series' ? 'series' : 'movie';
  const frame = useFrame();
  const { u } = frame;
  const L = layout(u);
  const t = useStrings(strings);
  const shell = useStrings(shellStrings);
  const lang = useLang();
  const catalog = useCatalog();
  const genres = useGenres(catalog, type);
  const lists = useLists(catalog);

  // ── The list: a catalog row, else a filtered row's filters ──
  const rowId = typeof params.row === 'string' ? params.row : undefined;
  const row = useMemo(
    () => (rowId ? rowById(catalog, type, genres, rowId) : discoverRow(catalog, type, filtersOf(params))),
    [rowId, catalog, type, genres, params],
  );
  // A row that is not there (once the genres answered): the page says so.
  const missing = !row && (!rowId || genres !== undefined);
  const watched = useWatched();
  const grid = useGridList(lists, row, false, watched);

  const focus = useMemo(() => createListFocus(CELL), []);
  const { cols, cell, posterH, rowH } = posterGrid(u, frame.rail);
  const items = missing ? [] : grid.titles;
  const renderCell = usePosterCell(cell, posterH, row?.style === 'top10', watched);
  const onPress = useCallback(
    (x: Title, pos: number) => {
      openTitle(x);
      pushFrom<GridSaved>(save, { pos }, 'title', { id: x.id });
    },
    [save],
  );

  // ── Focus on arrival: the saved poster (Back), else the first poster ──
  const [first, setFirst] = useState<string | undefined>();
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || !items || !items.length) return;
    arrived.current = true;
    if (saved) focus.want(Math.min(saved.pos, items.length - 1));
    else setFirst(cellKey(0));
  }, [items, saved, focus]);
  useInitialFocus(first, !!first);

  const heading = rowId && row ? rowTitle(row, lang) : type === 'movie' ? shell.sections.movies : shell.sections.series;
  return (
    <View
      style={{ flex: 1, paddingTop: (u.stacked ? frame.top : 0) + L.top, paddingBottom: frame.bottom }}
      testID="screen-browse"
    >
      <View
        style={{
          minHeight: L.bar,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: u.gutter,
          marginBottom: u.stacked ? 4 : u.px(16),
        }}
      >
        {/* A TV has the remote's Back; touch screens a button. */}
        {u.tv ? null : (
          <View style={{ marginRight: u.stacked ? 8 : u.px(24) }}>
            <BackButton />
          </View>
        )}
        <PageTitle title={heading} testID="browse-heading" style={{ flex: 1 }} />
      </View>
      <GridArea
        id="browse"
        u={u}
        items={items}
        cols={cols}
        cell={cell}
        posterH={posterH}
        rowH={rowH}
        inset={u.gutter}
        focus={focus}
        renderCell={renderCell}
        onPress={onPress}
        onExit={stay}
        onEndReached={grid.onEndReached}
        emptyText={missing || grid.failed ? t.failed : t.empty}
        more={grid.more && { label: grid.more === 'retry' ? t.retry : t.loadMore, onPress: grid.onMore }}
        resetLabel={t.clear}
      />
    </View>
  );
}

// ── The grid area: skeletons, the grid, or what to do (also Search's filtered grid) ──

interface GridAreaProps<T> {
  /** Test ids `<id>-grid`, `-loading`, `-empty`, `-more`; the grid's focus group `<id>-grid`. */
  id: string;
  u: Ui;
  items: readonly T[] | undefined;
  cols: number;
  cell: number;
  posterH: number;
  rowH: number;
  inset: number;
  focus: ReturnType<typeof createListFocus>;
  renderCell(a: GridCellArgs<T>): ReactElement;
  onPress(x: T, pos: number): void;
  onExit(dir: 'up' | 'down' | 'left' | 'right', pos: number): boolean;
  onEndReached(): void;
  /** Why there is nothing: an empty list, one that failed, no match. */
  emptyText: string;
  /** Filters that match nothing: one button that clears them. */
  onReset?(): void;
  resetLabel: string;
  /** The last item: Retry a page that failed, or Load more (as ARVIO). */
  more?: { label: string; onPress(): void };
  /** Scrolls with the grid (phones: the page above it). */
  header?: ReactElement;
}

export function GridArea<T extends { id: string; poster?: string }>(p: GridAreaProps<T>): ReactElement {
  const { u, items, cols, cell, posterH, rowH, inset, id } = p;
  // The grid that replaces the skeleton fades in; a list known at once shows at once.
  const skeleton = useRef(false);
  const moreKey = `${id}-more`;
  const more = p.more ? (
    <FocusGroup
      style={{
        flexDirection: 'row',
        paddingLeft: inset,
        paddingTop: u.stacked ? 8 : u.px(8),
        paddingBottom: u.stacked ? 24 : u.px(48),
      }}
    >
      <Button icon="refresh" label={p.more.label} focusKey={moreKey} testID={moreKey} onPress={p.more.onPress} />
    </FocusGroup>
  ) : undefined;
  const { onExit } = p;
  const exit = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right', pos: number): boolean => {
      if (dir === 'down' && doesFocusableExist(moreKey)) {
        void setFocus(moreKey);
        return true;
      }
      return onExit(dir, pos);
    },
    [onExit, moreKey],
  );
  if (!items || !items.length) {
    let body: ReactElement;
    if (!items) {
      skeleton.current = true;
      // Two rows of posters pulsing in the grid's own places.
      const cells: ReactElement[] = [];
      for (let k = 0; k < cols * 2; k++) {
        cells.push(
          <Skel
            key={k}
            w={cell}
            h={posterH}
            r={u.radius.poster}
            style={{ marginRight: u.gap, marginBottom: rowH - posterH }}
          />,
        );
      }
      body = (
        <Pulse
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            paddingLeft: inset,
            paddingTop: u.ring + u.ringGap + u.lift,
            width: inset + cols * (cell + u.gap),
          }}
          testID={`${id}-loading`}
        >
          {cells}
        </Pulse>
      );
    } else
      body = (
        <View style={{ paddingLeft: inset, paddingRight: u.gutter, paddingTop: u.stacked ? 8 : u.px(8) }}>
          <Text variant="body" tone="ash" testID={`${id}-empty`}>
            {p.emptyText}
          </Text>
          {p.more || p.onReset ? (
            <FocusGroup style={{ flexDirection: 'row', marginTop: u.stacked ? 12 : u.px(24) }}>
              {p.more ? (
                <Button
                  icon="refresh"
                  label={p.more.label}
                  focusKey={moreKey}
                  testID={moreKey}
                  onPress={p.more.onPress}
                />
              ) : (
                <Button icon="restart" label={p.resetLabel} focusKey={`${id}-empty-reset`} onPress={p.onReset!} />
              )}
            </FocusGroup>
          ) : null}
        </View>
      );
    return (
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {p.header}
        {body}
      </View>
    );
  }
  return (
    <FocusGroup focusKey={`${id}-grid`} style={{ flex: 1 }}>
      <FadeIn on={skeleton.current}>
        <PosterGrid
          items={items}
          cols={cols}
          cellWidth={cell}
          rowHeight={rowH}
          focus={p.focus}
          renderCell={p.renderCell}
          onPress={p.onPress}
          onExit={exit}
          onEndReached={p.onEndReached}
          imageOf={posterOf}
          inset={inset}
          header={p.header}
          footer={more}
          testID={`${id}-grid`}
        />
      </FadeIn>
    </FocusGroup>
  );
}
