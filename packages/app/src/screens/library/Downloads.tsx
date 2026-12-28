// The Library's Downloads: one row per film or episode kept on the device, newest title first, its episodes in order.
// A tap plays a whole one; one still on its way, or a held row, opens its menu. What they take and what is left is
// told above, with Manage (delete the watched ones, delete all).
import { memo, useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { episodeCode, formatSize, plural, useLang, useStrings } from '../../i18n';
import { nav } from '../../nav';
import { downloads, player, useDownloads, useDownloadsState, type Download } from '../../play';
import { savedPages, useUser } from '../../state';
import { DownloadMenu, downloadFraction, useDownloadLine } from '../../shell/downloads';
import { showTitle } from '../../shell/screen';
import {
  Confirm,
  EmptyState,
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
  useUi,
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

/** Its picture, kept with it: the episode's still, else the title's backdrop. */
function useSavedArt(x: Download): string | undefined {
  const [art, setArt] = useState<string>();
  // The page is written after the download is asked for: read again once the file starts.
  const begun = x.state !== 'queued' || x.received > 0;
  useEffect(() => {
    let gone = false;
    void savedPages.get(x.title.id).then((p) => {
      const still =
        x.season === undefined ? undefined : p?.seasons[x.season]?.find((e) => e.episode === x.episode)?.still;
      const own = still && still.indexOf('data:') === 0 ? still : p?.detail.backdrop;
      if (!gone) setArt(own ?? x.title.backdrop ?? x.title.poster);
    });
    return () => {
      gone = true;
    };
  }, [x.id, begun]);
  return art;
}

const Row = memo(function Row({ item: x, focused }: { item: Download; focused: boolean }): ReactElement {
  const u = useUi();
  const line = useDownloadLine(x);
  const art = useSavedArt(x);
  const watched = useUser((s) => !!s.entries[x.key]?.watched);
  const f = downloadFraction(x);
  const height = rowHeight(u) - gap(u);
  const h = height - u.size(16, 24);
  const w = Math.round((h * 16) / 9);
  const code = x.episode === undefined ? undefined : episodeCode(x.season!, x.episode);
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
          {code ? `${code} · ${x.title.name}` : x.title.name}
        </Text>
        <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginTop: u.size(2, 4) }}>
          {x.name && !u.stacked ? `${x.name} · ${line}` : line}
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
  end,
  scroll,
}: {
  rows: readonly Download[];
  focus: ListFocus;
  /** The row whose menu is open. */
  held: number | undefined;
  onHeld(pos: number | undefined): void;
  /** Before another page opens, from the row at `pos`. */
  leave(pos: number): void;
  onExit(dir: 'up' | 'down' | 'left' | 'right'): boolean;
  /** A row at `pos` is about to go. */
  onGone(pos: number): void;
  end: number;
  scroll: object;
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const press = useCallback(
    (x: Download, pos: number) => {
      if (x.state !== 'done') return onHeld(pos);
      leave(pos);
      nav.push('player');
      void player.playTitle(x.title, x.episode === undefined ? undefined : { season: x.season!, episode: x.episode });
    },
    [leave, onHeld],
  );
  const hold = useCallback((_x: Download, pos: number) => onHeld(pos), [onHeld]);
  const cell = useCallback(
    ({ item, focused }: { item: Download; focused: boolean }) => <Row item={item} focused={focused} />,
    [],
  );
  const item = held === undefined ? undefined : rows[held];
  if (!rows.length)
    return <EmptyState icon="download" title={t.noDownloads} body={t.noDownloadsBody} testID="library-empty" />;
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
          end={end}
          scroll={scroll}
          testID="library-downloads"
        />
      </FocusGroup>
      {item ? (
        <DownloadMenu
          id="library-dl"
          item={item}
          onClose={() => onHeld(undefined)}
          onInfo={() => {
            leave(held!);
            showTitle(item.title, item.season);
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
