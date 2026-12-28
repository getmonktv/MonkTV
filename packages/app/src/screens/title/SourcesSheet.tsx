// The sources panel: every candidate the user's sources have for this title (or episode), grouped by source in the
// user's order, each group in the order Play tries it (so the list's order is the retry order), the last used one
// pinned on top; each row its name and its chips (what the source says of it). Searching opens no stream; picking one
// plays it, whatever the automatic pick's limits. The search is the play controller's (`found`): the player's Sources
// panel shows what was found for what plays, pinned as playing, without searching again. Also the sheet that asks for
// a first source.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Title, TitleDetail } from '@monktv/catalog';
import { support as supportOf } from '@monktv/player';
import type { Candidate, Source } from '@monktv/sources';
import { localTag, plural, useLang } from '../../i18n';
import { sources as sourcesStore, user, titleKey, useSettings, useSources } from '../../state';
import {
  Busy,
  Button,
  Chip,
  EmptyState,
  FocusGroup,
  Focusable,
  IconButton,
  Inverted,
  ScrollPage,
  Sheet,
  Text,
  color,
  doesFocusableExist,
  getCurrentFocusKey,
  lineStyles,
  setFocus,
  surface,
  toast,
  useUi,
  type Ui,
  SyncLine,
  SyncRing,
} from '../../ui';
import { syncWords } from '../../ui/syncText';
import { downloadable, player, usePlay } from '../../play';
import { downloadStrings } from '../../shell/downloads';
import type { EpisodeRef } from '../../play';
import { panelOf, type Group } from './logic';
import { strings, type TitleStrings } from './strings';

const SHEET = 'title-src';
/** Candidates shown per source before "Show N more". */
const PAGE = 12;

const formatName = (c: Candidate): string | undefined =>
  c.format && c.format !== 'other' ? c.format.toUpperCase() : undefined;

const Item = memo(function Item({
  candidate: c,
  no,
  source,
  focusKey,
  pinned,
  onPick,
  onDownload,
  t,
  u,
}: {
  candidate: Candidate;
  /** The device cannot play it. */
  no: boolean;
  source: Source;
  focusKey: string;
  /** The chip of the item pinned on top. */
  pinned?: string;
  onPick(s: Source, c: Candidate): void;
  onDownload?(s: Source, c: Candidate): void;
  t: TitleStrings;
  u: Ui;
}): ReactElement {
  const format = formatName(c);
  const reason = no ? (format ? t.cannotPlay.replace('{format}', format) : t.cannotPlayThis) : undefined;
  const chip = { marginRight: u.size(6, 10), marginTop: u.size(6, 10) };
  const lang = useLang();
  const files = !!onDownload && !no && !c.waits && downloadable(c, supportOf);
  // Where it stands on the user's download service, and a torrent's seeders, before what the release says.
  const state = [
    c.ready ? t.ready : c.waits ? t.waits : undefined,
    c.seeders !== undefined ? plural(c.seeders, lang, { one: t.seedersOne, other: t.seedersOther }) : undefined,
  ].filter((x): x is string => !!x);
  const row = (
    <Focusable
      focusKey={focusKey}
      ringRadius={u.radius.panel}
      testID={focusKey}
      label={c.label}
      onPress={() => (reason ? toast(reason, 'error') : onPick(source, c))}
      focusStyle={u.tv ? lineStyles(u).focused : undefined}
      style={{
        ...surface(color),
        borderRadius: u.radius.panel,
        padding: u.size(12, 20),
        marginBottom: files ? 0 : u.size(8, 14),
        ...(files ? { flex: 1 } : {}),
      }}
    >
      {(focused) => (
        <Inverted.Provider value={u.tv && focused}>
          <View style={{ opacity: no ? 0.5 : 1 }}>
            <Text variant="body" tone={focused || !no ? 'bone' : 'ash'}>
              {c.label}
            </Text>
            {pinned || !c.sure || state.length || (c.tags && c.tags.length) ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {pinned ? <Chip label={pinned} tone="strong" style={chip} /> : null}
                {!c.sure ? <Chip label={t.possible} tone="outline" style={chip} /> : null}
                {state.map((s) => (
                  <Chip key={s} label={s} tone="outline" style={chip} />
                ))}
                {(c.tags ?? []).map((tag, i) => (
                  <Chip key={`${i}${tag}`} label={localTag(tag, lang)} tone="outline" style={chip} />
                ))}
              </View>
            ) : null}
            {reason ? (
              <Text variant="caption" tone="ash" style={{ marginTop: u.size(6, 10) }}>
                {t.notPlayable}
              </Text>
            ) : null}
          </View>
        </Inverted.Provider>
      )}
    </Focusable>
  );
  return files ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: u.size(8, 14) }}>
      {row}
      <View style={{ marginLeft: u.size(8, 16) }}>
        <IconButton
          icon="download"
          label={`${downloadStrings[lang].download}: ${c.label}`}
          focusKey={`${focusKey}-dl`}
          testID={`${focusKey}-dl`}
          onPress={() => onDownload!(source, c)}
        />
      </View>
    </View>
  ) : (
    row
  );
});

function GroupView({
  g,
  nameless,
  open,
  onMore,
  onPick,
  onDownload,
  t,
  u,
}: {
  g: Group;
  /** Its name is already the heading of the pinned copy right above. */
  nameless: boolean;
  open: boolean;
  onMore(): void;
  onPick(s: Source, c: Candidate): void;
  onDownload?(s: Source, c: Candidate): void;
  t: TitleStrings;
  u: Ui;
}): ReactElement {
  const lang = useLang();
  const { id, name } = g.source.entry;
  const syncing = useSources((s) => s.syncing === id) && g.state === 'error' && g.error === 'not-ready';
  // Still asked, or its lists on their way: the ring says it.
  const status =
    syncing || g.state === 'pending'
      ? undefined
      : g.state === 'error'
        ? t.errors[g.error ?? 'unreachable']
        : g.total
          ? undefined
          : t.notHere;
  const items = open ? g.items : g.items.slice(0, PAGE);
  return (
    <View style={{ marginBottom: u.size(16, 28) }} testID={`title-src-group-${g.index}`}>
      {nameless ? null : (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
            marginBottom: u.size(8, 14),
          }}
        >
          <Text variant="heading" numberOfLines={1} style={{ marginRight: u.size(10, 16), flexShrink: 1 }}>
            {name}
          </Text>
          {g.state === 'pending' || syncing ? (
            <View style={{ marginRight: u.size(8, 12) }}>
              <SyncRing />
            </View>
          ) : null}
          {/* A list still to load is no error. */}
          {status ? (
            <Text variant="caption" tone={g.state === 'error' && g.error !== 'not-ready' ? 'bone' : 'ash'}>
              {status}
            </Text>
          ) : null}
        </View>
      )}
      {syncing ? (
        <View style={{ maxWidth: u.stacked ? undefined : u.px(720), marginBottom: u.size(8, 14) }}>
          <SyncLine id={id} fallback={syncWords[lang].updating} testID={`title-src-sync-${id}`} />
        </View>
      ) : null}
      {items.map((x, pos) => (
        <Item
          key={pos}
          candidate={x.candidate}
          no={x.support === 'no'}
          source={g.source}
          focusKey={`${SHEET}-${g.index}-${pos}`}
          onPick={onPick}
          onDownload={onDownload}
          t={t}
          u={u}
        />
      ))}
      {items.length < g.items.length ? (
        <FocusGroup style={{ flexDirection: 'row' }}>
          <Button
            label={plural(g.items.length - items.length, lang, t.showMore)}
            focusKey={`${SHEET}-${g.index}-more`}
            onPress={onMore}
            testID={`${SHEET}-${g.index}-more`}
          />
        </FocusGroup>
      ) : null}
    </View>
  );
}

interface SourcesSheetProps {
  title: Title | TitleDetail;
  ep?: EpisodeRef;
  /** "S1 E3 · Name" for an episode. */
  subtitle?: string;
  onClose(): void;
  onPick(source: Source, candidate: Candidate, ep?: EpisodeRef): void;
  /** Downloads a file picked by hand; none where the device keeps none, nor in the player. */
  onDownload?(source: Source, candidate: Candidate, ep?: EpisodeRef): void;
  onAddSource(): void;
  /** In the player: what plays, pinned on top; the search that found it is shown, not run again. */
  playing?: { sourceId: string; key: string };
  /** In the player: no cover on wide screens, as its other panels. */
  overVideo?: boolean;
}

const NO_RESULTS = {};

export function SourcesSheet({
  title,
  ep,
  subtitle,
  onClose,
  onPick,
  onDownload,
  onAddSource,
  playing,
  overVideo,
}: SourcesSheetProps): ReactElement {
  const u = useUi();
  const lang = useLang();
  const t = strings[lang];
  const [open, setOpen] = useState<Readonly<Record<number, boolean>>>({});
  /** Bumped when a sync ends while a source had no lists yet: the search runs again. */
  const [round, setRound] = useState(0);
  const season = ep?.season;
  const episode = ep?.episode;
  const key = titleKey(title, season, episode);
  const found = usePlay((s) => (s.found && s.found.userKey === key ? s.found : undefined));
  useEffect(() => {
    // A search already under way or done for this (the player's: the one that found what plays) is shown; a sync that
    // ended while a list was missing searches again.
    if (round === 0 && player.getState().found?.userKey === key) return;
    void player.search(title, season !== undefined && episode !== undefined ? { season, episode } : undefined);
  }, [title, season, episode, round]);
  useEffect(() => () => player.endSearch(key), [key]);

  const list = found?.sources;
  const results = found?.results ?? NO_RESULTS;
  const last = playing ?? user.get(key)?.last ?? user.get(title.id)?.last;
  const qualityFilters = useSettings((s) => s.qualityFilters);
  const panel = useMemo(
    () => panelOf(list ?? [], results, last, supportOf, qualityFilters),
    [list, results, last, qualityFilters],
  );
  const total = list ? list.length : 0;
  const pending = !list || panel.answered < total;
  const counted = (s: string): string => s.replace('{done}', String(panel.answered)).replace('{total}', String(total));
  const empty = !!list && !pending && panel.found === 0 && panel.failed === 0;
  useEffect(() => {
    if (!panel.waiting) return undefined;
    return sourcesStore.subscribe((s, p) => {
      if (p.syncing && !s.syncing) setRound((n) => n + 1);
    });
  }, [panel.waiting]);
  const pick = useCallback((s: Source, c: Candidate) => onPick(s, c, ep), [onPick, ep]);

  const keep = useMemo(() => onDownload && ((s: Source, c: Candidate) => onDownload(s, c, ep)), [onDownload, ep]);

  // A source whose only answer is pinned has nothing more to show; one with more goes on under it, when it comes first.
  const groups = panel.groups.filter((g) => g.items.length || !g.total);
  const goesOn = !!panel.pinned && groups[0]?.source === panel.pinned.source;

  // The focus waits inside the sheet until there is something to focus, then goes to the first item.
  const firstGroup = panel.groups.find((x) => x.items.length);
  const first = panel.pinned ? `${SHEET}-pin` : empty ? `${SHEET}-add` : firstGroup && `${SHEET}-${firstGroup.index}-0`;
  useEffect(() => {
    if (!first) return;
    const cur = getCurrentFocusKey();
    if (!cur || cur === SHEET || cur.indexOf(`${SHEET}-`) !== 0 || !doesFocusableExist(cur)) void setFocus(first);
  }, [first]);

  // "Show N more" goes away: the focus moves to the first item it added, once that has mounted.
  const want = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (want.current && doesFocusableExist(want.current)) {
      void setFocus(want.current);
      want.current = undefined;
    }
  });

  return (
    <Sheet
      title={t.sources}
      icon="sources"
      subtitle={subtitle}
      overVideo={overVideo}
      focusKey={SHEET}
      onClose={onClose}
      testID="title-sources-sheet"
    >
      {pending ? (
        <View style={{ alignItems: 'center', marginBottom: u.size(12, 24) }}>
          <Busy size={u.size(40, 64)} />
          {total > 1 ? (
            <Text
              variant="caption"
              tone="ash"
              style={{ marginTop: u.size(8, 16) }}
              testID="title-src-progress"
              accessibilityLiveRegion="polite"
              accessibilityLabel={counted(t.searching)}
            >
              {counted(t.count)}
            </Text>
          ) : null}
        </View>
      ) : null}
      <ScrollPage fit>
        {empty ? (
          // Nothing found is not an error: the monk sleeps, his Play red.
          <EmptyState
            mood="still"
            small
            inline
            title={t.none}
            action={{
              label: t.addSource,
              icon: 'plus',
              focusKey: `${SHEET}-add`,
              testID: `${SHEET}-add`,
              onPress: onAddSource,
            }}
            testID="title-src-empty"
          />
        ) : null}
        {panel.pinned ? (
          <View style={{ marginBottom: goesOn ? 0 : u.size(16, 28) }}>
            <Text variant="heading" numberOfLines={1} style={{ marginBottom: u.size(8, 14) }}>
              {panel.pinned.source.entry.name}
            </Text>
            <Item
              candidate={panel.pinned.item.candidate}
              no={panel.pinned.item.support === 'no'}
              source={panel.pinned.source}
              focusKey={`${SHEET}-pin`}
              pinned={playing ? t.playingNow : t.lastUsed}
              onPick={pick}
              onDownload={keep}
              t={t}
              u={u}
            />
          </View>
        ) : null}
        {empty
          ? null
          : groups.map((g, i) => (
              <GroupView
                key={g.source.entry.id}
                g={g}
                nameless={!i && goesOn}
                open={!!open[g.index]}
                t={t}
                u={u}
                onPick={pick}
                onDownload={keep}
                onMore={() => {
                  want.current = `${SHEET}-${g.index}-${PAGE}`;
                  setOpen((o) => ({ ...o, [g.index]: true }));
                }}
              />
            ))}
      </ScrollPage>
    </Sheet>
  );
}

/** No source yet: what to do, and the way to Settings (the sheet's own state, drawn like an empty screen). */
export function AddSourceSheet({ onClose, onAddSource }: { onClose(): void; onAddSource(): void }): ReactElement {
  const u = useUi();
  const t = strings[useLang()];
  return (
    <Sheet focusKey="title-add" onClose={onClose} testID="title-add-sheet">
      <EmptyState
        mood="still"
        title={t.addTitle}
        action={{
          label: t.addSource,
          icon: 'plus',
          focusKey: 'title-add-go',
          testID: 'title-add-go',
          onPress: onAddSource,
        }}
        inline
        style={{ paddingBottom: u.size(8, 16) }}
      />
    </Sheet>
  );
}
