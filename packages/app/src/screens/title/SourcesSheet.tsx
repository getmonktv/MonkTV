// The sources panel: every candidate the user's sources have for this title (or episode), grouped by source in the
// user's order, the last used one pinned on top. Searching opens no stream; picking one plays it. Also the sheet that
// asks for a first source.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Title, TitleDetail } from '@monktv/catalog';
import { support as supportOf } from '@monktv/player';
import { findAll, type Candidate, type FindResult, type Source } from '@monktv/sources';
import { plural, useLang } from '../../i18n';
import { sources as sourcesStore, user, titleKey } from '../../state';
import {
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
  toast,
  useUi,
  type Ui,
} from '../../ui';
import { queryOf } from '../../play';
import { panelOf, type EpisodeRef, type Group, type Shown } from './logic';
import { strings, type TitleStrings } from './strings';

const SHEET = 'title-src';
/** Candidates shown per source before "Show N more". */
const PAGE = 12;

const supportOfCandidate = (c: Candidate) => (c.format ? supportOf(c.format) : 'maybe');
const formatName = (c: Candidate): string | undefined =>
  c.format && c.format !== 'other' ? c.format.toUpperCase() : undefined;

const Item = memo(function Item({
  shown,
  focusKey,
  pinned,
  onPick,
  t,
  u,
}: {
  shown: Shown;
  focusKey: string;
  pinned: boolean;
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
      ringRadius={u.radius.poster}
      testID={focusKey}
      label={c.label}
      onPress={() => (reason ? toast(reason, 'error') : onPick())}
      style={{
        backgroundColor: color.stone,
        borderRadius: u.radius.poster,
        padding: u.stacked ? 12 : u.px(20),
        marginBottom: u.stacked ? 8 : u.px(14),
      }}
    >
      {(focused) => (
        <View style={{ opacity: no ? 0.5 : 1 }}>
          <Text variant="body" tone={focused || !no ? 'bone' : 'ash'}>
            {c.label}
          </Text>
          {pinned || !c.sure || (c.tags && c.tags.length) ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {pinned ? <Chip label={t.lastUsed} tone="strong" style={chip} /> : null}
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

function GroupView({
  g,
  open,
  onMore,
  onPick,
  t,
  u,
}: {
  g: Group;
  open: boolean;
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
          alignItems: 'baseline',
          flexWrap: 'wrap',
          marginBottom: u.stacked ? 8 : u.px(14),
        }}
      >
        <Text variant="heading" numberOfLines={1} style={{ marginRight: u.stacked ? 10 : u.px(16), flexShrink: 1 }}>
          {g.source.entry.name}
        </Text>
        {/* A list still loading is no error. */}
        <Text variant="caption" tone={g.state === 'error' && g.error !== 'not-ready' ? 'ember' : 'ash'}>
          {status}
        </Text>
      </View>
      {items.map((x, pos) => (
        <Item
          key={pos}
          shown={x}
          focusKey={`${SHEET}-${g.index}-${pos}`}
          pinned={false}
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

export interface SourcesSheetProps {
  title: Title | TitleDetail;
  ep?: EpisodeRef;
  /** "S1 E3 Name" for an episode. */
  subtitle?: string;
  onClose(): void;
  onPick(source: Source, candidate: Candidate, ep?: EpisodeRef): void;
  onAddSource(): void;
}

export function SourcesSheet({ title, ep, subtitle, onClose, onPick, onAddSource }: SourcesSheetProps): ReactElement {
  const u = useUi();
  const lang = useLang();
  const t = strings[lang];
  const [list, setList] = useState<Source[] | undefined>();
  const [results, setResults] = useState<Readonly<Record<string, FindResult>>>({});
  const [open, setOpen] = useState<Readonly<Record<number, boolean>>>({});
  /** Bumped when a sync ends while a source had no lists yet: the search runs again. */
  const [round, setRound] = useState(0);
  const season = ep?.season,
    episode = ep?.episode;
  useEffect(() => {
    const ctl = new AbortController();
    const at = season !== undefined && episode !== undefined ? { season, episode } : undefined;
    void sourcesStore
      .enabled()
      .then((l) => {
        if (ctl.signal.aborted) return undefined;
        setList(l);
        return findAll(l, queryOf(title, at), ctl.signal, (s, r) => {
          if (!ctl.signal.aborted) setResults((x) => ({ ...x, [s.entry.id]: r }));
        });
      })
      .catch(() => undefined);
    return () => ctl.abort();
  }, [title, season, episode, round]);

  const key = titleKey(title, season, episode);
  const last = user.get(key)?.last ?? user.get(title.id)?.last;
  const panel = useMemo(() => panelOf(list ?? [], results, last, supportOfCandidate), [list, results, last]);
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
  const first = panel.pinned
    ? `${SHEET}-pin`
    : empty
      ? `${SHEET}-add`
      : (() => {
          const g = panel.groups.find((x) => x.items.length);
          return g ? `${SHEET}-${g.index}-0` : undefined;
        })();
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
        <Text
          variant="caption"
          tone="ash"
          style={{ marginBottom: u.stacked ? 12 : u.px(24) }}
          testID="title-src-progress"
          accessibilityLiveRegion="polite"
        >
          {t.searching.replace('{done}', String(panel.answered)).replace('{total}', String(total || '…'))}
        </Text>
      ) : null}
      <ScrollPage fit>
        {empty ? (
          <View testID="title-src-empty" style={{ marginBottom: u.stacked ? 20 : u.px(40) }}>
            <Text variant="heading" style={{ marginBottom: u.stacked ? 6 : u.px(10) }}>
              {t.none}
            </Text>
            <Text variant="body" tone="ash" style={{ marginBottom: u.stacked ? 16 : u.px(28) }}>
              {t.noneHint}
            </Text>
            <FocusGroup style={{ flexDirection: 'row' }}>
              <Button
                primary
                icon="plus"
                label={t.addSource}
                focusKey={`${SHEET}-add`}
                onPress={onAddSource}
                testID={`${SHEET}-add`}
              />
            </FocusGroup>
          </View>
        ) : null}
        {panel.pinned ? (
          <View style={{ marginBottom: u.stacked ? 16 : u.px(28) }}>
            <Text variant="caption" tone="ash" style={{ marginBottom: u.stacked ? 6 : u.px(10) }}>
              {panel.pinned.source.entry.name}
            </Text>
            <Item
              shown={panel.pinned.item}
              focusKey={`${SHEET}-pin`}
              pinned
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
        icon="sources"
        title={t.addTitle}
        body={t.addBody}
        action={{
          label: t.addSource,
          icon: 'plus',
          focusKey: 'title-add-go',
          testID: 'title-add-go',
          onPress: onAddSource,
        }}
        style={{ flex: 0, paddingHorizontal: 0, paddingBottom: u.stacked ? 8 : u.px(16) }}
      />
    </Sheet>
  );
}
