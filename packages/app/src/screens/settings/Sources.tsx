// Sources: the ordered list (one row per source: its body opens the source's page, its switch turns it on or off), the
// page of one source (state, name, link, guide, groups, order, remove) with its dialogs, and the page of its channel
// groups (hide and order). Rows are keyed and focus-keyed by position; a page names its source by id.
import { memo, useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Linking, View } from 'react-native';
import type { Account, ChannelList, GuideStatus, Offers, Source, SourceEntry } from '@monktv/sources';
import {
  formatDate,
  formatDay,
  formatNumber,
  formatShortDate,
  formatTime,
  plural,
  useLang,
  useStrings,
  type Lang,
} from '../../i18n';
import { nav } from '../../nav';
import { platform } from '../../platform';
import {
  playable,
  profiles,
  settings,
  sources,
  useAdultShown,
  useSettings,
  useSources,
  type SourceItem,
} from '../../state';
import { moveName, type GroupPrefs } from '../../state/settings';
import {
  Button,
  Dialog,
  EmptyState,
  FocusList,
  Focusable,
  Icon,
  Line,
  PhoneInput,
  Pressable,
  QrCode,
  ReorderList,
  Ring,
  ringRoom,
  Sheet,
  Switch,
  Text,
  TextField,
  color,
  createListFocus,
  lineStyles,
  toast,
  useUi,
  type Ui,
  surface,
  SyncLine,
  veil,
} from '../../ui';
import { shellStrings } from '../../shell/strings';
import { useInitialFocus } from '../../shell/screen';
import { useHintToast } from '../../shell/hints';
import { Actions, AppButton, ChoiceSheet, Page, Section, after } from './controls';
import {
  ADD_KEY,
  addErrorKey,
  SHIFT_STEPS,
  accountLine,
  filterGroups,
  guideLine,
  guideLink,
  noGuide,
  type GuideLine,
  groupRows,
  rowState,
  shiftLabel,
  sourcesValue,
  syncDay,
  toggleHidden,
  type GroupRow,
} from './model';
import { strings, type SettingsStrings } from './strings';

/** Opens another settings page; `from` is the control the focus comes back to. */
export type Go = (to: { page: string; id?: string }, from: string) => void;

/** The opened Source of an entry. */
function useSource(entry: SourceEntry | undefined): Source | undefined {
  const [source, setSource] = useState<Source | undefined>();
  useEffect(() => {
    if (!entry) return undefined;
    let live = true;
    sources.open(entry).then(
      (s) => {
        if (live) setSource(s);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [entry]);
  return source;
}

/** What `read` (stable) says of each source, read again after every sync. */
function usePerSource<T>(
  entries: readonly SourceEntry[],
  read: (s: Source) => Promise<T | undefined> | undefined,
): Readonly<Record<string, T | undefined>> {
  const syncing = useSources((s) => s.syncing);
  const [values, setValues] = useState<Readonly<Record<string, T | undefined>>>({});
  useEffect(() => {
    if (syncing) return undefined;
    let live = true;
    void Promise.all(
      entries.map((e) =>
        sources
          .open(e)
          .then(read)
          .then(
            (a) => [e.id, a] as const,
            () => [e.id, undefined] as const,
          ),
      ),
    ).then((list) => {
      if (!live) return;
      const out: Record<string, T | undefined> = {};
      for (const [id, a] of list) out[id] = a;
      setValues(out);
    });
    return () => {
      live = false;
    };
  }, [entries, syncing, read]);
  return values;
}

const readAccount = (s: Source): Promise<Account | undefined> | undefined => s.account?.();
const readGuide = (s: Source): Promise<GuideStatus | undefined> | undefined => s.guideStatus?.();
/** What each source knows about its account (end date, streams allowed), read again after every sync. */
const useAccounts = (entries: readonly SourceEntry[]): Readonly<Record<string, Account | undefined>> =>
  usePerSource(entries, readAccount);
/** What each source's last sync found of its guide. */
const useGuides = (entries: readonly SourceEntry[]): Readonly<Record<string, GuideStatus | undefined>> =>
  usePerSource(entries, readGuide);

/** A source's guide status in words: the guide in use, none, or why its link gave none; ember when it needs the
 *  user. */
export function guideText(
  g: GuideLine,
  t: SettingsStrings,
  lang: Lang,
  kind: SourceEntry['kind'],
): { text: string; tone: 'bone' | 'ember' } {
  if (g.key === 'none') return { text: t.guideNone[kind === 'm3u' ? 'playlist' : 'other'], tone: 'bone' };
  if (g.key === 'failed') {
    const why = `${t.guideWho[g.from]}: ${t.guideWhy[g.error]}`;
    const kept = g.kept ? ` · ${t.guideKept.replace('{date}', formatDay(g.kept / 1000, lang, 'short'))}` : '';
    return { text: why + kept, tone: 'ember' };
  }
  const total = formatNumber(g.channels, lang);
  const cover =
    g.matched >= g.channels && g.channels > 1
      ? t.guideCoverAll.replace('{total}', total)
      : plural(g.matched, lang, { one: t.guideCoverOne, other: t.guideCoverOther }).replace('{total}', total);
  const until = t.guideUntil.replace('{day}', formatDay(g.until, lang, 'short'));
  return { text: [t.guideFrom[g.from], cover, until].join(' · '), tone: g.late ? 'ember' : 'bone' };
}

/** The root's Sources value: "None", how many play, or "{n} to check" in ember. */
export function useSourcesValue(t: SettingsStrings): { text: string; tone: 'ash' | 'ember' } {
  const entries = useSources((s) => s.entries);
  const plays = useMemo(() => entries.filter(playable), [entries]);
  const failed = useSources((s) => s.failed);
  const v = sourcesValue(plays, failed, useAccounts(plays), Date.now());
  if (!v.count) return { text: t.sourcesNone, tone: 'ash' };
  if (v.check) return { text: t.sourcesCheck.replace('{n}', String(v.check)), tone: 'ember' };
  return { text: String(v.count), tone: 'ash' };
}

/** What a source gives, in words: "Channels · Films · 3 Home rows". */
export function givesText(o: Offers | undefined, t: SettingsStrings, lang: Lang): string {
  if (!o) return '';
  const out: string[] = [];
  if (o.channels) out.push(t.tags.channels);
  if (o.films) out.push(t.tags.films);
  if (o.series) out.push(t.tags.series);
  if (o.subtitles) out.push(t.tags.subtitles);
  if (o.rows) out.push(plural(o.rows, lang, { one: t.rowsOne, other: t.rowsOther }));
  return out.join(' · ');
}

/** A row's second line; `sync`: it shows the sync's progress instead. */
type RowLine = { text: string; tone: 'ash' | 'ember'; sync?: boolean };

/** A row's second line: its kind, its end date, then what it gives; syncing (then its progress, RowText), failed and
 *  expired say only that. */
function rowLine(
  entry: SourceItem,
  t: SettingsStrings,
  lang: Lang,
  s: { syncing: boolean; failed: boolean; account: Account | undefined; builtin?: boolean; noGuide?: boolean },
): RowLine {
  const state = rowState(entry, s, Date.now());
  const kind = s.builtin ? t.tags.builtin : (t.kindsShort[entry.kind] ?? entry.kind);
  const head = entry.owner ? `${kind} · ${t.scopeMe}` : kind;
  if (entry.offers?.setup && !entry.enabled) return { text: `${head} · ${t.tags.setup}`, tone: 'ember' };
  const urgent: Partial<Record<typeof state.key, string>> = {
    syncing: t.rowSyncing,
    failed: t.rowFailed,
    expired: t.rowExpired,
  };
  const now = urgent[state.key];
  if (now) return { text: `${head} · ${now}`, tone: state.tone, sync: state.key === 'syncing' };
  // The end date and a missing guide before what it gives: a phone's line cuts its end.
  const parts = [head];
  if (state.key === 'expires' && state.date)
    parts.push(t.rowExpires.replace('{date}', formatShortDate(state.date, lang)));
  if (s.noGuide) parts.push(t.rowNoGuide);
  parts.push(givesText(entry.offers, t, lang));
  return { text: parts.filter(Boolean).join(' · '), tone: 'ash' };
}

// ── The list ──

/** "Add", then Play order (what plays, numbered, moved in place), then Extras (subtitles and Home rows; the built-in
 *  add-ons first), shown even with no source. */
export function SourcesBody({ t, go }: { t: SettingsStrings; go: Go }): ReactElement {
  const u = useUi();
  const lang = useLang();
  const entries = useSources((s) => s.entries);
  const builtins = useSources((s) => s.builtins);
  const syncing = useSources((s) => s.syncing);
  const failed = useSources((s) => s.failed);
  const plays = useMemo(() => entries.filter(playable), [entries]);
  const extras = useMemo(() => builtins.concat(entries.filter((e) => !playable(e))), [builtins, entries]);
  const accounts = useAccounts(plays);
  const guides = useGuides(plays);
  const builtinIds = useMemo(() => new Set(builtins.map((b) => b.id)), [builtins]);
  const add = (): void => go({ page: 'add' }, ADD_KEY);
  useHintToast(ORDER_HINT, u.tv ? t.holdHintTv : t.holdHint, plays.length > 1);
  const words = useMemo(() => ({ moving: t.moving, up: t.moveUp, down: t.moveDown }), [t]);
  const [setting, setSetting] = useState<SourceEntry | undefined>();
  const note = { marginTop: u.stacked ? -2 : u.px(-6), marginBottom: u.stacked ? 10 : u.px(16) };
  return (
    <View testID="settings-sources">
      <Line icon="plus" label={t.add} chevron focusKey={ADD_KEY} testID={ADD_KEY} onPress={add} />
      <Section label={t.playOrder} testID="src-play" />
      {plays.length ? (
        <>
          {plays.length > 1 ? (
            <Text variant="caption" tone="ash" style={note}>
              {t.playOrderNote}
            </Text>
          ) : null}
          <ReorderList
            items={plays}
            prefix="src"
            words={words}
            label={(e) =>
              `${e.name}, ${rowLine(e, t, lang, { syncing: syncing === e.id, failed: !!failed[e.id], account: accounts[e.id], noGuide: noGuide(guides[e.id]) }).text}`
            }
            dim={(e) => !e.enabled}
            renderBody={(e, pos) => (
              <RowText
                entry={e}
                line={rowLine(e, t, lang, {
                  syncing: syncing === e.id,
                  failed: !!failed[e.id],
                  account: accounts[e.id],
                  noGuide: noGuide(guides[e.id]),
                })}
                testID={`src-${pos}-status`}
              />
            )}
            renderAside={(e, pos) => <RowSwitch entry={e} t={t} focusKey={`src-${pos}-on`} onSetUp={setSetting} />}
            onPress={(e, pos) => go({ page: 'source', id: e.id }, `src-${pos}`)}
            onMove={(e, to) => sources.move(e.id, to)}
            testID="src-list"
          />
        </>
      ) : (
        <Text variant="body" tone="ash" style={note} testID="src-play-empty">
          {t.playEmpty}
        </Text>
      )}
      <Section label={t.extras} testID="src-extras" />
      <Text variant="caption" tone="ash" style={note}>
        {t.extrasNote}
      </Text>
      {extras.map((e, i) => (
        <ExtraRow
          key={i}
          pos={i}
          entry={e}
          line={rowLine(e, t, lang, {
            syncing: syncing === e.id,
            failed: !!failed[e.id],
            account: undefined,
            builtin: builtinIds.has(e.id),
          })}
          t={t}
          go={go}
          onSetUp={setSetting}
        />
      ))}
      {setting ? <SetUpDialog t={t} entry={setting} onClose={() => setSetting(undefined)} /> : null}
    </View>
  );
}

/** Kept off until it is set up: its row has "Set up" instead of a switch. */
const needsSetUp = (e: SourceEntry): boolean => !!e.offers?.setup && !e.enabled;

/** The one-time hint of a held press that moves a row (Sources and Home rows). */
export const ORDER_HINT = 'order-hold';

/** A row's name (dimmed when off) and its second line: while it syncs, how far (as ARVIO's playlist rows, with a bar). */
const RowText = memo(function RowText({
  entry,
  line,
  testID,
}: {
  entry: SourceEntry;
  line: RowLine;
  testID: string;
}): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text
          variant="body"
          tone={entry.enabled ? 'bone' : 'ash'}
          numberOfLines={1}
          style={{ fontWeight: '600', flexShrink: 1 }}
        >
          {entry.name}
        </Text>
        <Icon name="chevron-right" size={st.chevron} color={color.ash} />
      </View>
      {line.sync ? (
        <View style={{ marginTop: u.stacked ? 2 : u.px(4) }}>
          <SyncLine id={entry.id} fallback={line.text} testID={testID} />
        </View>
      ) : (
        <Text
          variant="caption"
          tone={line.tone}
          numberOfLines={1}
          style={{ marginTop: u.stacked ? 2 : u.px(4) }}
          testID={testID}
        >
          {line.text}
        </Text>
      )}
    </>
  );
});

/** A row's on/off switch, a control of its own beside the row's body; "Set up" instead for an add-on that must be set
 *  up first (a switch only ever switches). */
function RowSwitch({
  entry,
  t,
  focusKey,
  onSetUp,
}: {
  entry: SourceEntry;
  t: SettingsStrings;
  focusKey: string;
  onSetUp(e: SourceEntry): void;
}): ReactElement {
  const u = useUi();
  const pad = u.stacked ? 16 : u.px(32);
  // Room for the row's ring and the switch's own, so the row's focus never runs over the switch.
  const gap = 2 * ringRoom(u) + pad / 2;
  if (needsSetUp(entry))
    return (
      <View style={{ alignSelf: 'center', marginLeft: gap, marginRight: pad }}>
        <Button label={t.setUp} focusKey={focusKey} testID={focusKey} onPress={() => onSetUp(entry)} />
      </View>
    );
  return (
    <Focusable
      focusKey={focusKey}
      testID={focusKey}
      role="switch"
      checked={entry.enabled}
      label={t.useLabel.replace('{name}', entry.name)}
      lift={false}
      style={{
        alignSelf: 'center',
        minWidth: 44,
        minHeight: 44,
        justifyContent: 'center',
        marginLeft: gap,
        marginRight: pad,
      }}
      onPress={() => sources.setEnabled(entry.id, !entry.enabled)}
    >
      {(focused) => (
        <View>
          <Switch on={entry.enabled} />
          <Ring u={u} radius={u.radius.pill} on={focused} />
        </View>
      )}
    </Focusable>
  );
}

/** An Extras row: no number (they have no order); its body opens its page, its switch turns it on or off. */
const ExtraRow = memo(function ExtraRow({
  pos,
  entry,
  line,
  t,
  go,
  onSetUp,
}: {
  pos: number;
  entry: SourceItem;
  line: RowLine;
  t: SettingsStrings;
  go: Go;
  onSetUp(e: SourceEntry): void;
}): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  const pad = u.stacked ? 16 : u.px(32);
  const key = `ext-${pos}`;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'stretch',
        minHeight: u.stacked ? 64 : u.px(104),
        marginBottom: st.line.marginBottom,
        borderRadius: u.radius.panel,
        ...surface(color, true),
      }}
    >
      <Focusable
        focusKey={key}
        testID={key}
        label={`${entry.name}, ${line.text}`}
        ringRadius={u.radius.panel}
        style={{ flex: 1, minWidth: 0, justifyContent: 'center', paddingLeft: pad, paddingRight: st.gap }}
        onPress={() => go({ page: 'source', id: entry.id }, key)}
      >
        <RowText entry={entry} line={line} testID={`${key}-status`} />
      </Focusable>
      <RowSwitch entry={entry} t={t} focusKey={`${key}-on`} onSetUp={onSetUp} />
    </View>
  );
});

// ── One source ──

/** When each source last synced (the sources store keeps it in kv). Read again after every sync. */
function useLastSync(id: string, syncing: boolean): number | undefined {
  const [last, setLast] = useState<number | undefined>();
  useEffect(() => {
    if (syncing) return undefined;
    let live = true;
    platform.kv.get<Record<string, number>>('app:sync').then(
      (v) => {
        if (live) setLast(v?.[id]);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [id, syncing]);
  return last;
}

/** The source's guide time shift in minutes, and a setter for what the user just picked. */
function useGuideShift(source: Source | undefined): [number, (m: number) => void] {
  const [shift, setShift] = useState(0);
  useEffect(() => {
    let live = true;
    source?.guideShift?.().then(
      (m) => {
        if (live) setShift(m);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [source]);
  return [shift, setShift];
}

type Loaded = { state: 'loading' | 'error' | 'ready'; channels?: ChannelList };

/** A source's channel list (its header: the channels stay in storage): read again after each of its syncs, and on
 *  `retry`. */
function useChannels(source: Source | undefined, syncing: boolean): Loaded & { retry(): void } {
  const [st, setSt] = useState<Loaded>({ state: 'loading' });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!source?.channels || syncing) return undefined;
    const c = new AbortController();
    source.channels(c.signal).then(
      (channels) => {
        if (!c.signal.aborted) setSt({ state: 'ready', channels });
      },
      () => {
        if (!c.signal.aborted) setSt({ state: 'error' });
      },
    );
    return () => c.abort();
  }, [source, syncing, tries]);
  const retry = useCallback(() => setTries((n) => n + 1), []);
  return { ...st, retry };
}

type SourceOverlay = 'rename' | 'guide' | 'shift' | 'remove' | 'order' | 'setup' | undefined;

export function SourcePage({ id, go, focus }: { id: string; go: Go; focus?: string }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const lang = useLang();
  const entries = useSources((s) => s.entries);
  const builtin = useSources((s) => s.builtins.find((b) => b.id === id));
  const entry: SourceItem | undefined = entries.find((e) => e.id === id) ?? builtin;
  const plays = useMemo(() => entries.filter(playable), [entries]);
  const pos = plays.findIndex((e) => e.id === id);
  const syncing = useSources((s) => s.syncing === id);
  const failed = useSources((s) => s.failed[id]);
  const source = useSource(entry);
  const last = useLastSync(id, syncing);
  const one = useMemo(() => (entry ? [entry] : NO_ENTRIES), [entry]);
  const account = accountLine(useAccounts(one)[id], Date.now());
  const guideStatus = useGuides(one)[id];
  const guide = guideLine(guideStatus, Date.now());
  const [shift, setShift] = useGuideShift(source);
  const groups = useGroupRows(source, id, syncing);
  const [overlay, setOverlay] = useState<SourceOverlay>();
  const [updating, setUpdating] = useState(false);
  useInitialFocus(entry ? (focus ?? 'src-use') : 'gone-back');
  if (!entry) return <GonePage t={t} />;

  const sync = !entry.enabled
    ? { text: t.useOff, tone: 'ash' as const }
    : syncing
      ? { text: t.syncing, tone: 'ash' as const }
      : failed
        ? { text: t.syncFailed.replace('{why}', t.syncErrors[failed]), tone: 'ember' as const }
        : last
          ? {
              text:
                syncDay(last, Date.now()) === 'today'
                  ? t.syncedToday.replace('{time}', formatTime(last / 1000, lang))
                  : t.synced.replace('{date}', formatDate(last / 1000, lang)),
              tone: 'bone' as const,
            }
          : undefined;
  const update = (): void => {
    if (updating) return;
    setUpdating(true);
    sources.update(id, new AbortController().signal).then(
      () => {
        setUpdating(false);
        toast(t.updated.replace('{name}', entry.name));
      },
      (e: unknown) => {
        setUpdating(false);
        toast(t.errors[addErrorKey(e)], 'error');
      },
    );
  };
  const refresh = (): void => {
    if (!entry.enabled || syncing) return;
    if (!sources.refresh(id)) toast(t.refreshPlaying);
  };
  const hidden = groups.rows.filter((g) => g.hidden).length;
  const groupsValue =
    groups.state === 'ready'
      ? plural(groups.rows.length, lang, { one: t.groupsOne, other: t.groupsOther }) +
        (hidden ? t.groupsHidden.replace('{h}', String(hidden)) : '')
      : undefined;
  const gap = u.stacked ? 4 : u.px(8);
  const close = (): void => setOverlay(undefined);
  const gives = givesText(entry.offers, t, lang);
  return (
    <Page header={{ title: entry.name }} testID="src-page">
      <View style={{ marginBottom: u.stacked ? 16 : u.px(32) }}>
        <Text variant="caption" tone="ash" testID="src-page-kind">
          {builtin ? t.tags.builtin : (t.kinds[entry.kind] ?? entry.kind)}
        </Text>
        {gives ? (
          <Text variant="body" style={{ marginTop: gap }} testID="src-page-gives">
            {t.gives.replace('{list}', gives)}
          </Text>
        ) : null}
        {syncing && entry.enabled ? (
          <View style={{ marginTop: gap, maxWidth: u.stacked ? undefined : u.px(720) }}>
            <SyncLine id={id} fallback={t.syncing} variant="body" tone="bone" testID="src-page-sync" />
          </View>
        ) : sync ? (
          <Text variant="body" tone={sync.tone} style={{ marginTop: gap }} testID="src-page-sync">
            {sync.text}
          </Text>
        ) : null}
        {failed === 'blocked-here' || failed === 'app-only' ? (
          <View style={{ marginTop: u.stacked ? 12 : u.px(24) }}>
            <AppButton testID="src-app" />
          </View>
        ) : null}
        {account ? (
          <View testID="src-page-account">
            {account.expires ? (
              <Text variant="body" tone={account.expired ? 'ember' : 'bone'} style={{ marginTop: gap }}>
                {(account.expired ? t.expired : t.expires).replace('{date}', formatDate(account.expires, lang))}
              </Text>
            ) : null}
            {account.connections ? (
              <Text variant="body" style={{ marginTop: gap }}>
                {(account.connections === 1 ? t.connection : t.connections).replace('{n}', String(account.connections))}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
      <Line
        label={t.use}
        checked={entry.enabled}
        focusKey="src-use"
        testID="src-use"
        onPress={() => sources.setEnabled(id, !entry.enabled)}
      />
      {builtin ? null : (
        <>
          <Line
            label={t.scopeLabel}
            value={entry.owner ? t.scopeMe : t.scopeAll}
            note={entry.owner ? t.scopeMeNote : t.scopeAllNote}
            focusKey="src-scope"
            testID="src-scope"
            onPress={() => sources.setOwner(id, entry.owner ? undefined : profiles.now().id)}
          />
          {source?.sync ? (
            <Line
              label={t.refresh}
              dim={!entry.enabled || syncing}
              focusKey="src-refresh"
              testID="src-refresh"
              onPress={refresh}
            />
          ) : null}
          {entry.offers?.configurable ? (
            <Line label={t.setUp} chevron focusKey="src-setup" testID="src-setup" onPress={() => setOverlay('setup')} />
          ) : null}
          {entry.offers?.rows ? (
            <Line
              label={t.homeRows}
              value={String(entry.offers.rows)}
              chevron
              focusKey="src-rows"
              testID="src-rows"
              onPress={() => go({ page: 'home' }, 'src-rows')}
            />
          ) : null}
          {source?.update ? (
            <Line
              label={t.update}
              note={t.updateNote}
              dim={updating}
              focusKey="src-update"
              testID="src-update"
              onPress={update}
            />
          ) : null}
          <Line
            label={t.name}
            value={entry.name}
            chevron
            focusKey="src-rename"
            testID="src-rename"
            onPress={() => setOverlay('rename')}
          />
          <Line
            label={t.editLink}
            chevron
            focusKey="src-edit"
            testID="src-edit"
            onPress={() => go({ page: 'edit', id }, 'src-edit')}
          />
          {pos >= 0 && plays.length > 1 ? (
            <Line
              label={t.order}
              value={t.orderOf.replace('{i}', String(pos + 1)).replace('{n}', String(plays.length))}
              chevron
              focusKey="src-order"
              testID="src-order"
              onPress={() => setOverlay('order')}
            />
          ) : null}
          {source && (source.guide || source.setGuide) ? <Section label={t.guideSection} /> : null}
          {source?.setGuide ? (
            <>
              {guide ? <GuideStatusLine g={guide} t={t} lang={lang} kind={entry.kind} /> : null}
              <Text variant="caption" tone="ash" style={{ marginBottom: u.stacked ? 10 : u.px(16) }}>
                {t.guideAbout}
              </Text>
              <Line
                label={t.guideLink}
                {...(guideStatus ? { value: t.guideLinkValue[guideLink(guideStatus)!] } : {})}
                chevron
                focusKey="src-guide"
                testID="src-guide"
                onPress={() => setOverlay('guide')}
              />
            </>
          ) : null}
          {source?.setGuideShift ? (
            <Line
              label={t.shift}
              note={t.shiftNote}
              value={shiftLabel(shift, t.shiftNone)}
              chevron
              focusKey="src-shift"
              testID="src-shift"
              onPress={() => setOverlay('shift')}
            />
          ) : null}
          {source?.channels ? (
            <>
              <Section label={t.channelsSection} />
              <Line
                label={t.groups}
                {...(groupsValue ? { value: groupsValue } : {})}
                chevron
                focusKey="src-groups"
                testID="src-groups"
                onPress={() => go({ page: 'groups', id }, 'src-groups')}
              />
            </>
          ) : null}
          <View style={{ marginTop: u.stacked ? 24 : u.px(48), alignItems: u.stacked ? 'stretch' : 'flex-start' }}>
            <Button
              danger
              label={t.removeSource}
              focusKey="src-remove"
              testID="src-remove"
              onPress={() => setOverlay('remove')}
            />
          </View>
        </>
      )}
      {overlay === 'rename' ? <RenameDialog t={t} entry={entry} onClose={close} /> : null}
      {overlay === 'guide' && source ? (
        <GuideDialog t={t} source={source} status={guideStatus} onClose={close} />
      ) : null}
      {overlay === 'shift' ? (
        <ChoiceSheet
          title={t.shift}
          options={SHIFT_STEPS.map((m) => ({ value: String(m), label: shiftLabel(m, t.shiftNone) }))}
          value={String(shift)}
          onPick={(v) => {
            setShift(Number(v));
            void sources.setGuideShift(id, Number(v)).catch(() => undefined);
          }}
          onClose={close}
        />
      ) : null}
      {overlay === 'remove' ? <RemoveDialog t={t} entry={entry} onClose={close} /> : null}
      {overlay === 'setup' ? <SetUpDialog t={t} entry={entry} onClose={close} /> : null}
      {overlay === 'order' ? (
        <ChoiceSheet
          title={t.order}
          options={plays.map((e, j) => ({
            value: String(j),
            label: (j === pos ? t.orderHere : j < pos ? t.orderBefore : t.orderAfter)
              .replace('{nth}', t.nth(j + 1))
              .replace('{name}', e.name),
          }))}
          value={String(pos)}
          onPick={(v) => sources.move(id, Number(v))}
          onClose={close}
        />
      ) : null}
    </Page>
  );
}

const NO_ENTRIES: readonly SourceEntry[] = [];

/** An empty state inside a scrolling Settings page: centred across, a little below the header (a scroll view has no
 *  height to centre in). */
const pageEmpty = (u: Ui) => ({ paddingTop: u.stacked ? 40 : u.px(80) });

/** The source of this page was removed meanwhile. */
export function GonePage({ t }: { t: SettingsStrings }): ReactElement {
  const u = useUi();
  const shell = useStrings(shellStrings);
  return (
    <Page header={{ title: t.sections.sources }} testID="src-page">
      <EmptyState
        icon="sources"
        title={t.gone}
        action={{ label: shell.back, focusKey: 'gone-back', testID: 'gone-back', onPress: () => nav.back() }}
        inline
        style={pageEmpty(u)}
      />
    </Page>
  );
}

/**
 * Sets an add-on up on its own page, then takes the link that page gives: a centred dialog. Touch screens open the page;
 * a TV shows it as a QR code for the phone, and the link comes back typed or sent from the phone. The new link
 * replaces the add-on in place (only its manifest is read) and turns it on when setup was all it lacked.
 */
function SetUpDialog({ t, entry, onClose }: { t: SettingsStrings; entry: SourceEntry; onClose(): void }): ReactElement {
  const u = useUi();
  const [page, setPage] = useState<string | undefined>();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const ctl = useMemo(() => new AbortController(), []);
  useEffect(() => () => ctl.abort(), [ctl]);
  useEffect(() => {
    let live = true;
    sources
      .open(entry)
      .then((s) => s.configure?.())
      .then(
        (url) => {
          if (live) setPage(url);
        },
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [entry]);
  const save = (url = link): void => {
    const v = url.trim();
    if (busy) return;
    if (!v) {
      setError(t.errors.empty);
      return;
    }
    setBusy(true);
    setError(undefined);
    sources.add({ url: v, kind: entry.kind }, ctl.signal, entry.id).then(
      (r) => {
        if (ctl.signal.aborted) return;
        setBusy(false);
        if ('needs' in r) {
          setError(t.errors['not-a-source']);
          return;
        }
        toast(t.saved.replace('{name}', entry.name));
        onClose();
      },
      (e: unknown) => {
        if (ctl.signal.aborted) return;
        setBusy(false);
        setError(t.errors[addErrorKey(e)]);
      },
    );
  };
  const tv = platform.isTV;
  const side = u.stacked ? 160 : u.px(240);
  return (
    <Dialog
      title={t.setUpTitle.replace('{name}', entry.name)}
      focusKey="setup-dialog"
      initialFocus={tv ? 'setup-link' : 'setup-open'}
      onClose={onClose}
      testID="setup-dialog"
    >
      <Text variant="body" tone="ash" style={{ marginBottom: u.stacked ? 12 : u.px(24) }}>
        {tv ? t.setUpBodyTv : t.setUpBody}
      </Text>
      {tv && page ? (
        <View style={{ alignItems: 'center', marginBottom: u.stacked ? 12 : u.px(24) }}>
          <QrCode text={page} side={side} label={t.setUpOpen} testID="setup-qr" />
        </View>
      ) : null}
      {!tv ? (
        <View style={{ alignItems: u.stacked ? 'stretch' : 'flex-start', marginBottom: u.stacked ? 12 : u.px(24) }}>
          <Button
            icon="link"
            label={t.setUpOpen}
            disabled={!page}
            focusKey="setup-open"
            testID="setup-open"
            onPress={() => {
              if (page) void Linking.openURL(page).catch(() => undefined);
            }}
          />
        </View>
      ) : null}
      <TextField
        label={t.setUpLink}
        value={link}
        onChangeText={(v) => {
          setLink(v);
          setError(undefined);
        }}
        keyboard="url"
        placeholder="https://…/manifest.json"
        returnKeyType="go"
        focusKey="setup-link"
        testID="setup-link"
        {...(error ? { error } : {})}
        onSubmit={() => save()}
      />
      <Actions stack={u.stacked}>
        <Button
          primary
          label={busy ? t.checking : t.save}
          disabled={busy}
          focusKey="setup-save"
          testID="setup-save"
          onPress={() => save()}
        />
        <PhoneInput
          title={t.setUpTitle.replace('{name}', entry.name)}
          fields={[{ id: 'url', label: t.setUpLink, url: true }]}
          onValues={(v) => {
            if (v.url) {
              setLink(v.url);
              save(v.url);
            }
          }}
          focusKey="setup-phone"
        />
        <Button label={t.cancel} focusKey="setup-cancel" testID="setup-cancel" onPress={onClose} />
      </Actions>
    </Dialog>
  );
}

function RenameDialog({
  t,
  entry,
  onClose,
}: {
  t: SettingsStrings;
  entry: SourceEntry;
  onClose(): void;
}): ReactElement {
  const [name, setName] = useState(entry.name);
  const save = (): void => {
    sources.rename(entry.id, name);
    onClose();
  };
  return (
    <Dialog title={t.renameTitle} focusKey="rename-dialog" onClose={onClose} testID="rename-dialog">
      <TextField
        label={t.name}
        value={name}
        onChangeText={setName}
        autoFocus
        returnKeyType="done"
        focusKey="rename-input"
        testID="rename-input"
        onSubmit={save}
      />
      <Actions>
        <Button primary label={t.save} focusKey="rename-save" testID="rename-save" onPress={save} />
        <Button label={t.cancel} focusKey="rename-cancel" testID="rename-cancel" onPress={onClose} />
      </Actions>
    </Dialog>
  );
}

/** The Guide section's status line, in words (guideText). */
function GuideStatusLine({
  g,
  t,
  lang,
  kind,
}: {
  g: GuideLine;
  t: SettingsStrings;
  lang: Lang;
  kind: SourceEntry['kind'];
}): ReactElement {
  const u = useUi();
  const { text, tone } = guideText(g, t, lang, kind);
  return (
    <Text variant="body" tone={tone} style={{ marginBottom: u.stacked ? 6 : u.px(10) }} testID="src-guide-status">
      {text}
    </Text>
  );
}

/** The source's guide link (a secret: never read back). Saving it, or going back to the source's own, syncs again.
 *  Going back is offered only while the user's link is in use (or before a sync said whose it is); with no guide of
 *  the source's own it removes the link. */
function GuideDialog({
  t,
  source,
  status,
  onClose,
}: {
  t: SettingsStrings;
  source: Source;
  status: GuideStatus | undefined;
  onClose(): void;
}): ReactElement {
  const u = useUi();
  const [url, setUrl] = useState('');
  const [bad, setBad] = useState(false);
  const apply = (link: string): void => {
    onClose();
    const id = source.entry.id;
    source.setGuide?.(link).then(
      () => {
        if (!sources.refresh(id)) toast(t.refreshPlaying);
      },
      () => undefined,
    );
  };
  const save = (): void => {
    const link = url.trim();
    if (!/^https?:\/\/\S+$/i.test(link)) {
      setBad(true);
      return;
    }
    apply(link);
  };
  return (
    <Dialog title={t.guideDialog} focusKey="guide-dialog" onClose={onClose} testID="guide-dialog">
      <TextField
        label={t.guideLink}
        value={url}
        onChangeText={(v) => {
          setUrl(v);
          setBad(false);
        }}
        keyboard="url"
        placeholder="http://"
        autoFocus
        returnKeyType="go"
        focusKey="guide-input"
        testID="guide-input"
        note={t.guideDialogNote}
        {...(bad ? { error: t.guideBad } : {})}
        onSubmit={save}
      />
      <Actions stack={u.stacked}>
        <Button primary label={t.save} focusKey="guide-save" testID="guide-save" onPress={save} />
        {!status || status.from === 'user' ? (
          <Button
            label={status && !status.own ? t.guideRemove : t.guideReset}
            focusKey="guide-reset"
            testID="guide-reset"
            onPress={() => apply('')}
          />
        ) : null}
        <Button label={t.cancel} focusKey="guide-cancel" testID="guide-cancel" onPress={onClose} />
      </Actions>
    </Dialog>
  );
}

/** Asks before removing; the Sources page then gives the focus to the row that took its place, or to Add. */
function RemoveDialog({
  t,
  entry,
  onClose,
}: {
  t: SettingsStrings;
  entry: SourceEntry;
  onClose(): void;
}): ReactElement {
  const confirm = (): void => {
    onClose();
    nav.back();
    void sources.remove(entry.id).catch(() => undefined);
    toast(t.removed.replace('{name}', entry.name));
  };
  return (
    <Dialog
      title={t.removeTitle.replace('{name}', entry.name)}
      focusKey="remove-dialog"
      initialFocus="remove-cancel"
      onClose={onClose}
      testID="remove-dialog"
    >
      <Text variant="body" tone="ash">
        {t.removeBody}
      </Text>
      <Actions top>
        <Button danger label={t.removeGo} focusKey="remove-confirm" testID="remove-confirm" onPress={confirm} />
        <Button label={t.cancel} focusKey="remove-cancel" testID="remove-cancel" onPress={onClose} />
      </Actions>
    </Dialog>
  );
}

// ── Channel groups ──

/** A source's groups as the user arranged them (none for a source without channels). */
function useGroupRows(
  source: Source | undefined,
  id: string,
  syncing: boolean,
): { state: Loaded['state']; rows: GroupRow[]; retry(): void } {
  const data = useChannels(source, syncing);
  const prefs = useSettings((s) => s.groups[id]);
  const adult = useAdultShown();
  const rows = useMemo(() => groupRows(data.channels, prefs, adult), [data.channels, prefs, adult]);
  return { state: source && !source.channels ? 'ready' : data.state, rows, retry: data.retry };
}

const savePrefs = (id: string, p: GroupPrefs): void =>
  settings.update({ groups: { ...settings.getState().groups, [id]: p } });

export function GroupsPage({ id }: { id: string }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const lang = useLang();
  const entry = useSources((s) => s.entries.find((e) => e.id === id));
  const syncing = useSources((s) => s.syncing === id);
  const source = useSource(entry);
  const prefs = useSettings((s) => s.groups[id]);
  const groups = useGroupRows(source, id, syncing);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<GroupRow | undefined>();
  const openGroup = useCallback((g: GroupRow) => setOpen(g), []);
  const [reset, setReset] = useState(false);
  const focus = useMemo(() => createListFocus('grp'), []);
  const shown = useMemo(() => filterGroups(groups.rows, q), [groups.rows, q]);
  const filter = groups.rows.length > 12;
  useInitialFocus(entry ? (filter ? 'groups-filter' : 'grp-0') : 'gone-back', groups.state === 'ready');
  const itemHeight = u.stacked ? 64 : u.px(104);
  const rowGap = u.stacked ? 8 : u.px(12);
  const pad = u.stacked ? 16 : u.px(32);

  const toggle = useCallback(
    (g: GroupRow) => savePrefs(id, toggleHidden(settings.getState().groups[id], g.name)),
    [id],
  );
  const renderCell = useCallback(
    ({ item, focused }: { item: GroupRow; focused: boolean }) => (
      <GroupCell item={item} focused={focused} t={t} lang={lang} pad={pad} height={itemHeight - rowGap} />
    ),
    [t, lang, pad, itemHeight, rowGap],
  );
  // Touch: the switch the cell draws is pressed here, over it, beside the cell's own pressable. A TV hides and shows a
  // group in its sheet.
  const renderAside = useCallback(
    (item: GroupRow, pos: number) =>
      u.tv ? null : (
        <Pressable
          onPress={() => toggle(item)}
          accessibilityRole="switch"
          accessibilityLabel={item.name}
          aria-checked={!item.hidden}
          testID={`grp-${pos}-on`}
          style={{
            position: 'absolute',
            right: u.gutter,
            top: 0,
            bottom: rowGap,
            width: lineStyles(u).switchW + 2 * pad,
          }}
        />
      ),
    [u, pad, rowGap, toggle],
  );
  if (!entry) return <GonePage t={t} />;

  // The sheet closes, and the focus follows the group to its new place.
  const move = (g: GroupRow, to: 'top' | 1 | -1): void => {
    setOpen(undefined);
    const order = moveName(
      groups.rows.map((r) => r.name),
      g.name,
      to,
    );
    savePrefs(id, { ...prefs, order });
    const at = order.indexOf(g.name);
    after(() => focus.want(at));
  };
  const customised = !!prefs && !!((prefs.order && prefs.order.length) || (prefs.hidden && prefs.hidden.length));
  const line = (text: string): ReactElement => (
    <Text variant="body" tone="ash" style={{ paddingHorizontal: u.gutter }} testID="groups-state">
      {text}
    </Text>
  );
  let body: ReactElement;
  if (groups.state === 'loading')
    body = (
      <View style={{ paddingHorizontal: u.gutter }}>
        {[0, 1, 2].map((i) => (
          <View
            key={i}
            style={{
              height: itemHeight - rowGap,
              marginBottom: rowGap,
              borderRadius: u.radius.panel,
              backgroundColor: veil(0.06),
            }}
          />
        ))}
      </View>
    );
  else if (groups.state === 'error')
    body = (
      <View>
        {line(t.groupsError)}
        <View style={{ paddingHorizontal: u.gutter, marginTop: u.stacked ? 16 : u.px(32), flexDirection: 'row' }}>
          <Button
            label={t.refresh}
            focusKey="groups-refresh"
            testID="groups-refresh"
            onPress={() => {
              if (!sources.refresh(id)) toast(t.refreshPlaying);
              groups.retry();
            }}
          />
        </View>
      </View>
    );
  else if (!groups.rows.length) body = line(t.groupsEmpty);
  else if (!shown.length) body = line(t.groupsNone.replace('{q}', q.trim()));
  else
    body = (
      <FocusList
        items={shown}
        itemHeight={itemHeight}
        focus={focus}
        renderCell={renderCell}
        renderAside={renderAside}
        onPress={openGroup}
        inset={u.gutter}
        testID="groups-list"
      />
    );
  return (
    <Page
      header={{
        title: t.groups,
        subtitle: entry.name,
        ...(customised
          ? {
              right: (
                <Button
                  label={t.resetAll}
                  focusKey="groups-reset"
                  testID="groups-reset"
                  onPress={() => setReset(true)}
                />
              ),
            }
          : {}),
      }}
      list
      testID="groups-page"
    >
      {filter ? (
        <View style={{ paddingHorizontal: u.gutter, paddingTop: u.stacked ? 4 : u.px(8) }}>
          <TextField
            label={t.groupsFilter}
            value={q}
            onChangeText={setQ}
            returnKeyType="done"
            focusKey="groups-filter"
            testID="groups-filter"
          />
        </View>
      ) : null}
      {body}
      {open ? (
        <Sheet title={open.name} focusKey="grp-sheet" onClose={() => setOpen(undefined)} testID="grp-sheet">
          {q.trim() ? null : (
            <>
              <Line label={t.moveTop} focusKey="grp-top" testID="grp-top" onPress={() => move(open, 'top')} />
              <Line label={t.moveUp} focusKey="grp-up" testID="grp-up" onPress={() => move(open, -1)} />
              <Line label={t.moveDown} focusKey="grp-down" testID="grp-down" onPress={() => move(open, 1)} />
            </>
          )}
          <Line
            label={open.hidden ? t.show : t.hide}
            focusKey="grp-hide"
            testID="grp-hide"
            onPress={() => {
              setOpen(undefined);
              toggle(open);
            }}
          />
        </Sheet>
      ) : null}
      {reset ? (
        <Dialog
          title={t.resetAllTitle.replace('{name}', entry.name)}
          focusKey="groups-reset-dialog"
          initialFocus="groups-reset-cancel"
          onClose={() => setReset(false)}
          testID="groups-reset-dialog"
        >
          <Text variant="body" tone="ash">
            {t.resetAllBody}
          </Text>
          <Actions top>
            <Button
              primary
              label={t.resetAll}
              focusKey="groups-reset-confirm"
              testID="groups-reset-confirm"
              onPress={() => {
                setReset(false);
                settings.forgetSource(id);
              }}
            />
            <Button label={t.cancel} focusKey="groups-reset-cancel" onPress={() => setReset(false)} />
          </Actions>
        </Dialog>
      ) : null}
    </Page>
  );
}

const GroupCell = memo(function GroupCell({
  item,
  focused,
  t,
  lang,
  pad,
  height,
}: {
  item: GroupRow;
  focused: boolean;
  t: SettingsStrings;
  lang: Lang;
  pad: number;
  height: number;
}): ReactElement {
  const u = useUi();
  const count = plural(item.count, lang, { one: t.channelsOne, other: t.channelsOther });
  return (
    <View
      style={{
        height,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: pad,
        borderRadius: u.radius.panel,
        ...surface(color, true),
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="body" tone={item.hidden ? 'ash' : 'bone'} numberOfLines={1} style={{ fontWeight: '500' }}>
          {item.name}
        </Text>
        <Text variant="caption" tone="ash" numberOfLines={1}>
          {item.hidden ? `${count} · ${t.tagHidden}` : count}
        </Text>
      </View>
      <View style={{ marginLeft: lineStyles(u).gap }}>
        <Switch on={!item.hidden} />
      </View>
      <Ring u={u} radius={u.radius.panel} on={focused} />
    </View>
  );
});
