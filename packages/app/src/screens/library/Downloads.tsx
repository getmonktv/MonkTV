// The Library's Downloads: a card per title on its front page, a row per title on their own page, the one asked for last
// first; a series with several opens its episodes, in order. A tap plays a whole one; one still on its way, or a held
// row, opens its menu. What they take and what is left is told above, with Manage (delete the watched ones, delete all).
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Title } from '@monktv/catalog';
import { episodeCode, formatSize, plural, useLang, useStrings } from '../../i18n';
import { nav } from '../../nav';
import { platform } from '../../platform';
import { downloads, player, useDownloads, useDownloadsState, type Download } from '../../play';
import { savedPages, useUser } from '../../state';
import {
  DownloadMenu,
  downloadFraction,
  sumDownloads,
  useDownloadLine,
  useSumLine,
  type DownloadSum,
} from '../../shell/downloads';
import { showTitle } from '../../shell/screen';
import {
  Confirm,
  FilterChip,
  FocusGroup,
  FocusList,
  Icon,
  Img,
  Line,
  LineBox,
  MenuOverlay,
  Progress,
  Text,
  color,
  font,
  tabular,
  useUi,
  type CardItem,
  type ListFocus,
  type Ui,
} from '../../ui';
import { strings } from './strings';
import { downloadRows } from './model';

const rowHeight = (u: Ui): number => u.size(76, 132);
const gap = (u: Ui): number => u.size(8, 14);

/** The rows of the profile in use, in the order they show. */
export function useDownloadRows(): readonly Download[] {
  const items = useDownloads();
  return useMemo(() => downloadRows(items), [items]);
}

/** The titles that have some, each summed up. */
export function useDownloadTitles(rows: readonly Download[]): readonly DownloadSum[] {
  return useMemo(() => {
    const by = new Map<string, Download[]>();
    for (const x of rows) {
      const had = by.get(x.title.id);
      if (had) had.push(x);
      else by.set(x.title.id, [x]);
    }
    return [...by.values()].map((list) => sumDownloads(list)!);
  }, [rows]);
}

/** Their cards. With no network a card's art is the one kept with it, for
 *  the first ones (the art of many is heavy); a card is made again only when what it says changes. */
export function useDownloadCards(titles: readonly DownloadSum[]): readonly CardItem[] {
  const line = useSumLine();
  const [arts, setArts] = useState<Readonly<Record<string, string>>>({});
  const first = titles
    .slice(0, 12)
    .map((s) => s.now.title.id)
    .join(' ');
  useEffect(() => {
    if (platform.online || !first) return undefined;
    let gone = false;
    for (const id of first.split(' '))
      void savedPages.get(id).then((p) => {
        const art = p?.detail.backdrop;
        if (!gone && art) setArts((was) => (was[id] === art ? was : { ...was, [id]: art }));
      });
    return () => {
      gone = true;
    };
  }, [first]);
  const made = useRef(new Map<string, CardItem>());
  return useMemo(() => {
    const next = new Map<string, CardItem>();
    for (const s of titles) {
      const x = s.now.title;
      const was = made.current.get(x.id);
      const item: CardItem = {
        id: x.id,
        title: x.name,
        image: arts[x.id] ?? x.backdrop ?? x.poster,
        mark: x.logo,
        sub: line(s),
        progress: s.progress,
      };
      next.set(x.id, was && was.sub === item.sub && was.image === item.image ? was : item);
    }
    made.current = next;
    return [...next.values()];
  }, [titles, arts, line]);
}

/** Its picture, kept with it: the episode's still (not for a whole series), else the title's backdrop. */
function useSavedArt(x: Download, whole: boolean): string | undefined {
  const [art, setArt] = useState<string>();
  // The page is written after the download is asked for: read again once the file starts.
  const begun = x.state !== 'queued' || x.received > 0;
  useEffect(() => {
    let gone = false;
    void savedPages.get(x.title.id).then((p) => {
      const still =
        whole || x.season === undefined ? undefined : p?.seasons[x.season]?.find((e) => e.episode === x.episode)?.still;
      const own = still && still.indexOf('data:') === 0 ? still : p?.detail.backdrop;
      if (!gone) setArt(own ?? x.title.backdrop ?? x.title.poster);
    });
    return () => {
      gone = true;
    };
  }, [x.id, begun, whole]);
  return art;
}

/** `episodes`: in a page of one series, whose name is on top. */
const Row = memo(function Row({
  sum,
  focused,
  episodes,
}: {
  sum: DownloadSum;
  focused: boolean;
  episodes: boolean;
}): ReactElement {
  const x = sum.now;
  const whole = sum.count > 1;
  const u = useUi();
  const one = useDownloadLine();
  const all = useSumLine();
  const line = whole ? all(sum) : one(x);
  const art = useSavedArt(x, whole);
  const watched = useUser((s) => !whole && !!s.entries[x.key]?.watched);
  const f = whole ? sum.progress : downloadFraction(x);
  const height = rowHeight(u) - gap(u);
  const h = height - u.size(16, 24);
  const w = Math.round((h * 16) / 9);
  const code = whole || x.episode === undefined ? undefined : episodeCode(x.season!, x.episode);
  const label = (episodes && x.name) || x.title.name;
  return (
    <LineBox focused={focused} height={height}>
      <View
        style={{
          width: w,
          height: h,
          marginLeft: -u.size(8, 20),
          marginRight: u.size(12, 24),
          borderRadius: u.radius.poster,
          backgroundColor: color.stone,
          overflow: 'hidden',
        }}
      >
        <Img uri={art} width={w} height={h} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="body" numberOfLines={1} style={font('500')}>
          {code ? `${code} · ${label}` : label}
        </Text>
        <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginTop: u.size(2, 4) }}>
          {code && x.name && !episodes && !u.stacked ? `${x.name} · ${line}` : line}
        </Text>
        {f === undefined ? null : (
          <View style={{ marginTop: u.size(6, 10), maxWidth: u.px(900) }}>
            <Progress value={f} />
          </View>
        )}
      </View>
      {watched ? (
        <View style={{ marginLeft: u.size(10, 16) }}>
          <Icon name="check" size={u.size(20, 32)} color={color.ash} />
        </View>
      ) : null}
      {whole ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: u.size(10, 16) }}>
          {sum.done < sum.count ? (
            <Text variant="caption" tone="ash" style={[tabular, { marginRight: u.size(6, 12) }]}>
              {`${sum.done}/${sum.count}`}
            </Text>
          ) : null}
          <Icon name="chevron-right" size={u.size(18, 28)} color={color.ash} />
        </View>
      ) : null}
    </LineBox>
  );
});

/** What the downloads take and what is left, and Manage. */
export function DownloadsBar({ rows, onManage }: { rows: readonly Download[]; onManage(): void }): ReactElement | null {
  const u = useUi();
  const lang = useLang();
  const t = useStrings(strings);
  const free = useDownloadsState((s) => s.free);
  useEffect(() => void downloads?.readFree(), []);
  const used = rows.reduce((n, x) => n + x.received, 0);
  if (!rows.length) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flex: u.stacked ? 1 : undefined }}>
      <Text
        variant="caption"
        tone="ash"
        numberOfLines={1}
        style={{ flex: u.stacked ? 1 : undefined, marginRight: u.size(12, 24) }}
        testID="library-downloads-space"
      >
        {(free === undefined ? t.used : t.space)
          .replace('{used}', formatSize(used, lang))
          .replace('{free}', formatSize(free ?? 0, lang))}
      </Text>
      <View style={{ marginRight: -u.size(8, 10), marginBottom: -u.size(0, 10) }}>
        <FilterChip id="library-downloads-manage" label={t.manage} chevron onPress={onManage} />
      </View>
    </View>
  );
}

export function DownloadsBody({
  rows,
  focus,
  held,
  onHeld,
  leave,
  onExit,
  onGone,
  onOpen,
  episodes,
  scroll,
  end,
}: {
  rows: readonly DownloadSum[];
  focus: ListFocus;
  /** The row whose menu is open. */
  held: number | undefined;
  onHeld(pos: number | undefined): void;
  /** Before another page opens, from the row at `pos`. */
  leave(pos: number): void;
  onExit(dir: 'up' | 'down' | 'left' | 'right'): boolean;
  /** A row at `pos` is about to go. */
  onGone(pos: number): void;
  /** A series with several: its episodes. */
  onOpen(title: Title, pos: number): void;
  /** The rows are one series' episodes. */
  episodes: boolean;
  /** Handlers of its scroll view (the pull-down to Search). */
  scroll: object;
  end: number;
}): ReactElement {
  const u = useUi();
  const press = useCallback(
    ({ now: x, count }: DownloadSum, pos: number) => {
      if (count > 1) return onOpen(x.title, pos);
      if (x.state !== 'done') return onHeld(pos);
      leave(pos);
      nav.push('player');
      void player.playTitle(x.title, x.episode === undefined ? undefined : { season: x.season!, episode: x.episode });
    },
    [leave, onHeld, onOpen],
  );
  const hold = useCallback((_x: DownloadSum, pos: number) => onHeld(pos), [onHeld]);
  const cell = useCallback(
    ({ item, focused }: { item: DownloadSum; focused: boolean }) => (
      <Row sum={item} focused={focused} episodes={episodes} />
    ),
    [episodes],
  );
  const item = held === undefined ? undefined : rows[held];
  return (
    <>
      <FocusGroup key="downloads" focusKey="library-grid" preferred={`${focus.prefix}-0`} style={{ flex: 1 }}>
        <FocusList
          items={rows}
          itemHeight={rowHeight(u)}
          focus={focus}
          renderCell={cell}
          onPress={press}
          onLongPress={hold}
          onExit={onExit}
          radius={u.radius.panel}
          inset={u.gutter}
          scroll={scroll}
          end={end}
          testID="library-downloads"
        />
      </FocusGroup>
      {item ? (
        <DownloadMenu
          id="library-dl"
          items={item.items}
          onClose={() => onHeld(undefined)}
          onInfo={() => {
            leave(held!);
            showTitle(item.now.title, item.now.season);
          }}
          onRemove={() => onGone(held!)}
        />
      ) : null}
    </>
  );
}

/** Manage: the watched ones, or all of them, after asking. */
export function ManageDownloads({ rows, onClose }: { rows: readonly Download[]; onClose(): void }): ReactElement {
  const lang = useLang();
  const t = useStrings(strings);
  const entries = useUser((s) => s.entries);
  const [ask, setAsk] = useState<'watched' | 'all'>();
  const watched = rows.filter((x) => x.state === 'done' && entries[x.key]?.watched);
  if (ask) {
    const list = ask === 'all' ? rows : watched;
    return (
      <Confirm
        id="library-dl-all"
        title={plural(list.length, lang, t.removeAsk)}
        body={t.removeFrees.replace(
          '{size}',
          formatSize(
            list.reduce((n, x) => n + x.received, 0),
            lang,
          ),
        )}
        confirm={t.remove}
        onConfirm={() => void downloads?.remove(list.map((x) => x.id))}
        onClose={onClose}
      />
    );
  }
  return (
    <MenuOverlay title={t.manage} focusKey="library-manage" onClose={onClose} testID="library-manage">
      {watched.length ? (
        <Line
          icon="eye"
          label={t.removeWatched}
          value={String(watched.length)}
          focusKey="library-manage-watched"
          testID="library-manage-watched"
          onPress={() => setAsk('watched')}
        />
      ) : null}
      <Line
        icon="close"
        label={t.removeAll}
        focusKey="library-manage-all"
        testID="library-manage-all"
        onPress={() => setAsk('all')}
      />
    </MenuOverlay>
  );
}
