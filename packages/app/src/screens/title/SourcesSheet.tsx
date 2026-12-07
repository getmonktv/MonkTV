// The sources panel: every candidate the user's sources have for this title (or episode), grouped by source in the
// user's order, each group in the order Play tries it, the last used one pinned on top and the one Play opens first
// marked; each row its name and its chips (what the source says of it). Searching opens no stream; picking one plays
// it, whatever the automatic pick's limits. The search is the
// play controller's (`found`): the player's Sources panel shows what was found for what plays, pinned as playing,
// without searching again. Also the sheet that asks for a first source.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Title, TitleDetail } from '@monktv/catalog';
import { support as supportOf } from '@monktv/player';
import type { Candidate, Source } from '@monktv/sources';
import { plural, useLang } from '../../i18n';
import { sources as sourcesStore, user, titleKey, useSettings, useSources } from '../../state';
import {
  Busy,
  Mark,
  Button,
  Chip,
  EmptyState,
  FocusGroup,
  Focusable,
  ScrollPage,
  Sheet,
  Text,
  color,
  doesFocusableExist,
  getCurrentFocusKey,
  setFocus,
  surface,
  toast,
  useUi,
  type Ui,
  SyncLine,
} from '../../ui';
import { player, usePlay } from '../../play';
import { panelOf, type EpisodeRef, type Group, type Shown } from './logic';
import { strings, type TitleStrings } from './strings';

const SHEET = 'title-src';
/** Candidates shown per source before "Show N more". */
const PAGE = 12;

const formatName = (c: Candidate): string | undefined =>
  c.format && c.format !== 'other' ? c.format.toUpperCase() : undefined;

const Item = memo(function Item({
  shown,
  focusKey,
  pinned,
  first,
  onPick,
  t,
  u,
}: {
  shown: Shown;
  focusKey: string;
  /** The chip of the item pinned on top. */
  pinned?: string;
  /** Play opens it first. */
  first?: boolean;
  onPick(): void;
  t: TitleStrings;
  u: Ui;
}): ReactElement {
  const c = shown.candidate;
  const no = shown.support === 'no';
  const format = formatName(c);
  const reason = no ? (format ? t.cannotPlay.replace('{format}', format) : t.cannotPlayThis) : undefined;
  const chip = { marginRight: u.stacked ? 6 : u.px(10), marginTop: u.stacked ? 6 : u.px(10) };
  return (
    <Focusable
      focusKey={focusKey}
      ringRadius={u.radius.panel}
      testID={focusKey}
      label={c.label}
      onPress={() => (reason ? toast(reason, 'error') : onPick())}
      focusStyle={{ backgroundColor: color.cardFocus }}
      style={{
        ...surface(color),
        borderRadius: u.radius.panel,
        padding: u.stacked ? 12 : u.px(20),
        marginBottom: u.stacked ? 8 : u.px(14),
      }}
    >
      {(focused) => (
        <View style={{ opacity: no ? 0.5 : 1 }}>
          <Text variant="body" tone={focused || !no ? 'bone' : 'ash'}>
            {c.label}
          </Text>
          {first || pinned || !c.sure || (c.tags && c.tags.length) ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {first ? <Chip label={t.playsFirst} tone="strong" style={chip} testID={`${focusKey}-first`} /> : null}
              {pinned ? <Chip label={pinned} tone="strong" style={chip} /> : null}
              {!c.sure ? <Chip label={t.possible} tone="outline" style={chip} /> : null}
              {(c.tags ?? []).map((tag, i) => (
                <Chip key={`${i}${tag}`} label={tag} tone="outline" style={chip} />
              ))}
            </View>
          ) : null}
          {reason ? (
            <Text variant="caption" tone="ash" style={{ marginTop: u.stacked ? 6 : u.px(10) }}>
              {reason}
            </Text>
          ) : null}
        </View>
      )}
    </Focusable>
  );
});

/** How far the sync of a source whose lists are not stored yet is. */
function Loading({ id, u }: { id: string; u: Ui }): ReactElement | null {
  const on = useSources((s) => s.syncing === id);
  if (!on) return null;
  return (
    <View style={{ maxWidth: u.stacked ? undefined : u.px(720), marginBottom: u.stacked ? 8 : u.px(14) }}>
      <SyncLine id={id} fallback="" testID={`title-src-sync-${id}`} />
    </View>
  );
}

function GroupView({
  g,
  open,
  first,
  onMore,
  onPick,
  t,
  u,
}: {
  g: Group;
  open: boolean;
  first?: Candidate;
  onMore(): void;
  onPick(s: Source, c: Candidate): void;
  t: TitleStrings;
  u: Ui;
}): ReactElement {
  const lang = useLang();
  const status =
    g.state === 'pending'
      ? t.searchingOne
      : g.state === 'error'
        ? t.errors[g.error ?? 'unreachable']
        : g.total
          ? plural(g.total, lang, t.found)
          : t.notHere;
  const items = open ? g.items : g.items.slice(0, PAGE);
  return (
    <View style={{ marginBottom: u.stacked ? 16 : u.px(28) }} testID={`title-src-group-${g.index}`}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          marginBottom: u.stacked ? 8 : u.px(14),
        }}
      >
        <Text variant="heading" numberOfLines={1} style={{ marginRight: u.stacked ? 10 : u.px(16), flexShrink: 1 }}>
          {g.source.entry.name}
        </Text>
        {g.state === 'pending' ? (
          <View style={{ marginRight: u.stacked ? 8 : u.px(12) }}>
            <Mark mood="drawing" size={u.stacked ? 14 : u.px(24)} />
          </View>
        ) : null}
        {/* A list still loading is no error. */}
        <Text variant="caption" tone={g.state === 'error' && g.error !== 'not-ready' ? 'bone' : 'ash'}>
          {status}
        </Text>
      </View>
      {g.state === 'error' && g.error === 'not-ready' ? <Loading id={g.source.entry.id} u={u} /> : null}
      {items.map((x, pos) => (
        <Item
          key={pos}
          shown={x}
          focusKey={`${SHEET}-${g.index}-${pos}`}
          first={x.candidate === first}
          onPick={() => onPick(g.source, x.candidate)}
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
  /** "S1 E3 Name" for an episode. */
  subtitle?: string;
  onClose(): void;
  onPick(source: Source, candidate: Candidate, ep?: EpisodeRef): void;
  onAddSource(): void;
  /** In the player: what plays, pinned on top; the search that found it is shown, not run again. */
  playing?: { sourceId: string; key: string };
}

const NO_RESULTS = {};

export function SourcesSheet({
  title,
  ep,
  subtitle,
  onClose,
  onPick,
  onAddSource,
  playing,
}: SourcesSheetProps): ReactElement {
  const u = useUi();
  const lang = useLang();
  const t = strings[lang];
  const [open, setOpen] = useState<Readonly<Record<number, boolean>>>({});
  /** Bumped when a sync ends while a source had no lists yet: the search runs again. */
  const [round, setRound] = useState(0);
  const season = ep?.season,
    episode = ep?.episode;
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
  const autoMinQuality = useSettings((s) => s.autoMinQuality);
  const autoMaxQuality = useSettings((s) => s.autoMaxQuality);
  const autoMaxSizeGb = useSettings((s) => s.autoMaxSizeGb);
  const qualityFilters = useSettings((s) => s.qualityFilters);
  const panel = useMemo(
    () =>
      panelOf(list ?? [], results, last, supportOf, { autoMinQuality, autoMaxQuality, autoMaxSizeGb, qualityFilters }),
    [list, results, last, autoMinQuality, autoMaxQuality, autoMaxSizeGb, qualityFilters],
  );
  // In the player, what plays is pinned: nothing is about to open by itself.
  const opensFirst = playing ? undefined : panel.first;
  const total = list ? list.length : 0;
  const pending = !list || panel.answered < total;
  const empty = !!list && !pending && panel.found === 0 && panel.failed === 0;
  useEffect(() => {
    if (!panel.waiting) return undefined;
    return sourcesStore.subscribe((s, p) => {
      if (p.syncing && !s.syncing) setRound((n) => n + 1);
    });
  }, [panel.waiting]);
  const pick = useCallback((s: Source, c: Candidate) => onPick(s, c, ep), [onPick, ep]);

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
    <Sheet title={t.sources} focusKey={SHEET} onClose={onClose} testID="title-sources-sheet">
      {subtitle ? (
        <Text
          variant="body"
          tone="ash"
          numberOfLines={2}
          style={{ marginTop: u.stacked ? -6 : u.px(-12), marginBottom: u.stacked ? 12 : u.px(24) }}
        >
          {t.sourcesFor.replace('{ep}', subtitle)}
        </Text>
      ) : null}
      {pending ? (
        <View style={{ alignItems: 'center', marginBottom: u.stacked ? 12 : u.px(24) }}>
          <Busy size={u.stacked ? 40 : u.px(64)} />
          <Text
            variant="caption"
            tone="ash"
            style={{ marginTop: u.stacked ? 8 : u.px(16) }}
            testID="title-src-progress"
            accessibilityLiveRegion="polite"
          >
            {t.searching.replace('{done}', String(panel.answered)).replace('{total}', String(total || '…'))}
          </Text>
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
            body={t.noneHint}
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
          <View style={{ marginBottom: u.stacked ? 16 : u.px(28) }}>
            <Text variant="caption" tone="ash" style={{ marginBottom: u.stacked ? 6 : u.px(10) }}>
              {panel.pinned.source.entry.name}
            </Text>
            <Item
              shown={panel.pinned.item}
              focusKey={`${SHEET}-pin`}
              pinned={playing ? t.playingNow : t.lastUsed}
              first={panel.pinned.item.candidate === opensFirst}
              onPick={() => pick(panel.pinned!.source, panel.pinned!.item.candidate)}
              t={t}
              u={u}
            />
          </View>
        ) : null}
        {/* A source whose only answer is pinned above has nothing more to show. */}
        {empty
          ? null
          : panel.groups
              .filter((g) => g.items.length || !g.total)
              .map((g) => (
                <GroupView
                  key={g.source.entry.id}
                  g={g}
                  open={!!open[g.index]}
                  first={opensFirst}
                  t={t}
                  u={u}
                  onPick={pick}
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
        body={t.addBody}
        action={{
          label: t.addSource,
          icon: 'plus',
          focusKey: 'title-add-go',
          testID: 'title-add-go',
          onPress: onAddSource,
        }}
        inline
        style={{ paddingBottom: u.stacked ? 8 : u.px(16) }}
      />
    </Sheet>
  );
}
