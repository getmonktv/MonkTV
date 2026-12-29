// Sources: the ordered list (one row per source: its body opens the source's page, its switch turns it on or off), the
// page of one source (state, name, link, guide, groups, order, remove) with its dialogs, and the page of its channel
// groups (hide and order). Rows are keyed and focus-keyed by position; a page names its source by id.
import { memo, useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Linking, View } from 'react-native';
import type { Account, ChannelList, GuideStatus, Offers, Source, SourceEntry } from '@monktv/sources';
import {
  formatDay,
  formatNumber,
  formatShortDate,
  formatTime,
  plural,
  upcomingDate,
  useLang,
  useStrings,
  type Lang,
} from '../../i18n';
import { nav } from '../../nav';
import { platform } from '../../platform';
import {
  playable,
  profiles,
  useProfiles,
  settings,
  sources,
  useAdultShown,
  useSettings,
  useSources,
  type SourceItem,
} from '../../state';
import { isoDay } from '../../state/user';
import { moveName, resetGroups, toggleHidden } from '../../state/settings';
import {
  tabular,
  font,
  Button,
  Dialog,
  EmptyState,
  FocusList,
  Focusable,
  Group,
  Icon,
  Line,
  PhoneInput,
  Pressable,
  QrCode,
  ReorderList,
  Ring,
  Rule,
  Sheet,
  Switch,
  Text,
  TextField,
  color,
  createListFocus,
  lineStyles,
  toast,
  useRowFrame,
  useUi,
  type Ui,
  surface,
  SyncLine,
  SyncRing,
  Pulse,
  Skel,
  DialogActions,
  ChoiceLine,
  Confirm,
  NameDialog,
  SettingSwitch,
  Section,
} from '../../ui';
import { shellStrings } from '../../shell/strings';
import { useFrame, useInitialFocus } from '../../shell/screen';
import { reasonOf } from '../../state/sources';
import { useHintToast } from '../../shell/hints';
import { nearDay } from '../../live/grid';
import { AsideSwitch, asideStyle, AppButton, Page, after } from './controls';
import {
  ADD_KEY,
  KIND_FORM,
  SHIFT_STEPS,
  accountLine,
  filterGroups,
  guideLine,
  noGuide,
  type GuideLine,
  groupRows,
  rowState,
  shiftLabel,
  sourcesValue,
  type GroupRow,
} from './model';
import { strings, type SettingsStrings } from './strings';

/** Opens another settings page; `from` is the control the focus comes back to. */
export type Go = (to: { page: string; id?: string }, from: string) => void;

/** What `load` gives, asked again when `deps` change (undefined: not now). The last answer stays meanwhile; a failure
 *  keeps it. */
function useLoaded<T>(load: () => Promise<T> | undefined, deps: unknown[]): [T | undefined, (v: T) => void] {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    let live = true;
    load()?.then(
      (v) => {
        if (live) setValue(v);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, deps);
  return [value, setValue];
}

/** The opened Source of an entry. */
const useSource = (entry: SourceEntry | undefined): Source | undefined =>
  useLoaded(() => entry && sources.open(entry), [entry])[0];

/** What `read` (stable) says of each source, read again after every sync. */
function usePerSource<T>(
  entries: readonly SourceEntry[],
  read: (s: Source) => Promise<T | undefined> | undefined,
): Readonly<Record<string, T | undefined>> {
  const syncing = useSources((s) => s.syncing);
  const [values] = useLoaded(
    () =>
      syncing
        ? undefined
        : Promise.all(
            entries.map((e) =>
              sources
                .open(e)
                .then(read)
                .then(
                  (a) => [e.id, a] as const,
                  () => [e.id, undefined] as const,
                ),
            ),
          ).then((list) => Object.fromEntries(list)),
    [entries, syncing, read],
  );
  return values ?? NONE;
}
const NONE = {};

/** What each source knows about its account (end date, streams allowed). */
const readAccount = (s: Source): Promise<Account | undefined> | undefined => s.account?.();
/** What each source's last sync found of its guide. */
const readGuide = (s: Source): Promise<GuideStatus | undefined> | undefined => s.guideStatus?.();

/** A source's guide status in words: the guide in use, none, or why its link gave none (whose guide it is stands in
 *  the Guide link's value). */
function guideText(g: GuideLine, t: SettingsStrings, lang: Lang): string {
  if (g.key === 'none') return t.rowNoGuide;
  if (g.key === 'failed') {
    const kept = g.kept ? ` · ${t.guideKept.replace('{date}', formatDay(g.kept / 1000, lang, 'short'))}` : '';
    return t.guideWhy[g.error] + kept;
  }
  const cover =
    g.matched >= g.channels
      ? plural(g.channels, lang, { one: t.channelsOne, other: t.channelsOther })
      : t.guideCover.replace('{n}', formatNumber(g.matched, lang)).replace('{total}', formatNumber(g.channels, lang));
  return `${cover} · ${t.guideUntil.replace('{day}', formatDay(g.until, lang, 'short'))}`;
}

/** The root's Sources value: "None", how many play, or "{n} to check" in ember. */
export function useSourcesValue(t: SettingsStrings): { text: string; tone: 'ash' | 'bone' } {
  const entries = useSources((s) => s.entries);
  const plays = useMemo(() => entries.filter(playable), [entries]);
  const failed = useSources((s) => s.failed);
  const v = sourcesValue(plays, failed, usePerSource(plays, readAccount), Date.now());
  if (!v.count) return { text: t.sourcesNone, tone: 'ash' };
  if (v.check) return { text: t.sourcesCheck.replace('{n}', String(v.check)), tone: 'bone' };
  return { text: String(v.count), tone: 'ash' };
}

/** What a source gives, in words: "Channels · Movies · 3 Home rows". */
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

/** The day a subscription ends: "26 apr", with its year when it is another one. */
const dayText = (seconds: number, lang: Lang): string =>
  upcomingDate(isoDay(new Date(seconds * 1000)), lang) ?? formatShortDate(seconds, lang);

/** A row's second line; `sync`: it shows the sync's progress instead. */
type RowLine = { text: string; tone: 'ash' | 'bone'; sync?: boolean };

/** A row's second line: its kind, its end date, then what it gives; syncing (then its progress, RowText), failed and
 *  expired say only that. */
function rowLine(
  entry: SourceItem,
  t: SettingsStrings,
  lang: Lang,
  s: {
    syncing: boolean;
    failed: boolean;
    account: Account | undefined;
    builtin?: boolean;
    noGuide?: boolean;
    phone?: boolean;
  },
): RowLine {
  const state = rowState(entry, s, Date.now());
  const kind = s.builtin ? t.tags.builtin : (t.kindsShort[entry.kind] ?? entry.kind);
  // A source still named after its kind says it once.
  const head = [kind === entry.name ? '' : kind, entry.owner ? t.scopeMe : ''];
  const join = (...more: string[]): string => head.concat(more).filter(Boolean).join(' · ') || kind;
  const urgent: Partial<Record<typeof state.key, string>> = {
    syncing: t.rowSyncing,
    failed: t.rowFailed,
    expired: t.rowExpired,
  };
  const now = urgent[state.key];
  // What needs a look, alone on a phone: its line has no room for more.
  if (now) return { text: s.phone ? now : join(now), tone: state.tone, sync: state.key === 'syncing' };
  const parts: string[] = [];
  if (state.key === 'expires' && state.date) parts.push(t.rowExpires.replace('{date}', dayText(state.date, lang)));
  if (s.noGuide) parts.push(t.rowNoGuide);
  if (s.phone && parts.length) return { text: parts.join(' · '), tone: 'ash' };
  return { text: join(...parts, givesText(entry.offers, t, lang)), tone: 'ash' };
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
  const accounts = usePerSource(plays, readAccount);
  const guides = usePerSource(plays, readGuide);
  const builtinIds = useMemo(() => new Set(builtins.map((b) => b.id)), [builtins]);
  const add = (): void => go({ page: 'add' }, ADD_KEY);
  useHintToast(ORDER_HINT, u.tv ? t.holdHintTv : t.holdHint, plays.length > 1);
  const words = useMemo(() => ({ up: t.moveUp, down: t.moveDown }), [t]);
  const [setting, setSetting] = useState<SourceEntry | undefined>();
  const [editing, setEditing] = useState(false);
  const torrServer = useSettings((s) => s.torrServer);
  const note = { marginTop: u.size(-2, -6), marginBottom: u.size(10, 16), marginHorizontal: u.size(4, 8) };
  const playLine = (e: SourceEntry): RowLine =>
    rowLine(e, t, lang, {
      syncing: syncing === e.id,
      failed: !!failed[e.id],
      account: accounts[e.id],
      noGuide: noGuide(guides[e.id]),
      phone: u.stacked,
    });
  return (
    <View testID="settings-sources">
      <Line icon="plus" label={t.add} chevron focusKey={ADD_KEY} testID={ADD_KEY} onPress={add} />
      <Section label={t.playOrder} testID="src-play" />
      {plays.length ? (
        <ReorderList
          items={plays}
          prefix="src"
          words={words}
          label={(e) => `${e.name}, ${playLine(e).text}`}
          dim={(e) => !e.enabled}
          renderBody={(e, pos) => <RowText entry={e} line={playLine(e)} testID={`src-${pos}-status`} />}
          renderAside={(e, pos) => <RowSwitch entry={e} t={t} focusKey={`src-${pos}-on`} onSetUp={setSetting} />}
          onPress={(e, pos) => go({ page: 'source', id: e.id }, `src-${pos}`)}
          onMove={(e, to) => sources.move(e.id, to)}
          testID="src-list"
        />
      ) : (
        <Text variant="body" tone="ash" style={note} testID="src-play-empty">
          {t.playEmpty}
        </Text>
      )}
      {plays.length ? (
        <View style={{ marginTop: u.size(12, 24) }}>
          <SettingSwitch name="hideMissing" label={t.hideMissing} id="src-hide-missing" />
        </View>
      ) : null}
      <Section label={t.extras} testID="src-extras" />
      <Group>
        {extras.map((e, i) => {
          const builtin = builtinIds.has(e.id);
          const line = rowLine(e, t, lang, {
            syncing: syncing === e.id,
            failed: !!failed[e.id],
            account: undefined,
            builtin,
            phone: u.stacked,
          });
          // A built-in has nothing to set but its switch: no page.
          return builtin ? (
            <Line
              key={i}
              label={e.name}
              note={line.text}
              checked={e.enabled}
              focusKey={`ext-${i}`}
              testID={`ext-${i}`}
              onPress={() => sources.setEnabled(e.id, !e.enabled)}
            />
          ) : (
            <ExtraRow key={i} pos={i} entry={e} line={line} t={t} go={go} onSetUp={setSetting} />
          );
        })}
        <Line
          label={t.torrServer}
          // Without its scheme: the port is what one checks, and a phone's row would cut it.
          value={torrServer.replace(/^https?:\/\//i, '').replace(/\/$/, '') || t.torrServerOff}
          chevron
          focusKey="src-torrserver"
          testID="src-torrserver"
          onPress={() => setEditing(true)}
        />
      </Group>
      {setting ? <SetUpDialog t={t} entry={setting} onClose={() => setSetting(undefined)} /> : null}
      {editing ? <TorrServerDialog t={t} onClose={() => setEditing(false)} /> : null}
    </View>
  );
}

/** The TorrServer's address: torrents from add-ons play through it; empty turns them off. */
function TorrServerDialog({ t, onClose }: { t: SettingsStrings; onClose(): void }): ReactElement {
  const [draft, setDraft] = useState(settings.getState().torrServer);
  const save = (typed = draft): void => {
    settings.update({ torrServer: typed.trim() });
    onClose();
  };
  return (
    <Dialog title={t.torrServer} focusKey="torrserver-dialog" onClose={onClose} testID="torrserver-dialog">
      <TextField
        label={t.torrServer}
        hideLabel
        value={draft}
        onChangeText={setDraft}
        keyboard="url"
        placeholder="http://192.168.1.10:8090"
        autoFocus
        focusKey="torrserver-input"
        testID="torrserver-input"
        then="torrserver-save"
        note={t.torrServerNote}
      />
      <DialogActions>
        <Button primary label={t.save} focusKey="torrserver-save" testID="torrserver-save" onPress={() => save()} />
        <PhoneInput
          title={t.torrServer}
          fields={[{ id: 'url', label: t.torrServer, url: true }]}
          onValues={(v) => v.url && save(v.url)}
          focusKey="torrserver-phone"
        />
        <Button label={t.cancel} focusKey="torrserver-cancel" testID="torrserver-cancel" onPress={onClose} />
      </DialogActions>
    </Dialog>
  );
}

/** Kept off until it is set up: its row has "Set up" instead of a switch. */
const needsSetUp = (e: SourceEntry): boolean => !!e.offers?.setup && !e.enabled;

/** The one-time hint of a held press that moves a row (Sources and Home rows). */
export const ORDER_HINT = 'order-hold';

/** A row's name (dimmed when off) and its second line: while it syncs, how far (with a bar). */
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
          style={{ ...font('600'), flexShrink: 1 }}
        >
          {entry.name}
        </Text>
        <Icon name="chevron-right" size={st.chevron} color={color.ash} />
        {line.sync ? (
          <View style={{ marginLeft: u.size(8, 12) }}>
            <SyncRing />
          </View>
        ) : null}
      </View>
      {line.sync ? (
        <View style={{ marginTop: u.size(2, 4) }}>
          <SyncLine id={entry.id} fallback={line.text} testID={testID} />
        </View>
      ) : (
        <Text
          variant="caption"
          tone={line.tone}
          numberOfLines={1}
          style={[tabular, { marginTop: u.size(2, 4) }]}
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
  if (needsSetUp(entry))
    return (
      <View style={asideStyle(u)}>
        <Button label={t.setUp} focusKey={focusKey} testID={focusKey} onPress={() => onSetUp(entry)} />
      </View>
    );
  return (
    <AsideSwitch
      id={focusKey}
      label={t.useLabel.replace('{name}', entry.name)}
      on={entry.enabled}
      onPress={() => sources.setEnabled(entry.id, !entry.enabled)}
    />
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
  const pad = u.size(16, 32);
  const key = `ext-${pos}`;
  const frame = useRowFrame();
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'stretch',
          minHeight: u.size(64, 104),
          marginBottom: st.line.marginBottom,
          borderRadius: u.radius.panel,
          ...surface(color),
        },
        frame.band,
      ]}
    >
      {frame.rule ? <Rule inset={pad} /> : null}
      <Focusable
        focusKey={key}
        testID={key}
        label={`${entry.name}, ${line.text}`}
        ringRadius={frame.corners}
        lift={false}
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

type SourceOverlay = 'rename' | 'guide' | 'remove' | 'setup' | undefined;

export function SourcePage({ id, go, focus }: { id: string; go: Go; focus?: string }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const lang = useLang();
  const entries = useSources((s) => s.entries);
  const several = useProfiles((s) => s.list.length > 1);
  const entry = entries.find((e) => e.id === id);
  const plays = useMemo(() => entries.filter(playable), [entries]);
  const pos = plays.findIndex((e) => e.id === id);
  const syncing = useSources((s) => s.syncing === id);
  const failed = useSources((s) => s.failed[id]);
  const source = useSource(entry);
  const last = useSources((s) => s.lastSync[id]);
  const one = useMemo(() => (entry ? [entry] : NO_ENTRIES), [entry]);
  const account = accountLine(usePerSource(one, readAccount)[id], Date.now());
  const guideStatus = usePerSource(one, readGuide)[id];
  const guide = guideLine(guideStatus);
  const [shift = 0, setShift] = useLoaded(() => source?.guideShift?.(), [source]);
  const groups = useGroupRows(source, id, syncing);
  const [overlay, setOverlay] = useState<SourceOverlay>();
  const [updating, setUpdating] = useState(false);
  useInitialFocus(entry ? (focus ?? 'src-use') : 'gone-back');
  if (!entry) return <GonePage t={t} />;

  // An account that has ended says so by itself, below.
  const wrong =
    entry.enabled && !syncing && failed && !(failed === 'expired' && account?.expired)
      ? failed === 'other'
        ? t.rowFailed
        : t.syncFailed.replace('{why}', t.errors[failed])
      : undefined;
  const updated =
    last &&
    (nearDay(last / 1000, Date.now() / 1000) === 'today'
      ? t.syncedToday.replace('{time}', formatTime(last / 1000, lang))
      : formatShortDate(last / 1000, lang));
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
        toast(t.errors[reasonOf(e)], 'error');
      },
    );
  };
  const refresh = (): void => {
    if (!entry.enabled || syncing) return;
    if (!sources.refresh(id)) toast(t.refreshPlaying);
  };
  const hidden = groups.rows.filter((g) => g.hidden).length;
  const total = formatNumber(groups.rows.length, lang);
  const groupsValue =
    groups.state !== 'ready'
      ? undefined
      : hidden
        ? t.orderOf.replace('{i}', formatNumber(groups.rows.length - hidden, lang)).replace('{n}', total)
        : total;
  const gap = u.size(4, 8);
  const close = (): void => setOverlay(undefined);
  const gives = givesText(entry.offers, t, lang);
  const said = guide && guideText(guide, t, lang);
  const kind = t.kindsShort[entry.kind];
  // As in the list: a source still named after its kind says it once.
  const what = [kind === entry.name ? '' : kind, gives].filter(Boolean).join(' · ');
  return (
    <Page header={{ title: entry.name }} testID="src-page">
      <View style={{ marginBottom: u.size(16, 32) }}>
        {what ? (
          <Text variant="caption" tone="ash" testID="src-page-kind">
            {what}
          </Text>
        ) : null}
        {syncing && entry.enabled ? (
          // The name is the page's title: the ring is beside the line.
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              marginTop: gap,
              maxWidth: u.stacked ? undefined : u.px(720),
            }}
          >
            <SyncRing />
            <View style={{ flex: 1, marginLeft: u.size(8, 12) }}>
              <SyncLine id={id} fallback={t.rowSyncing} variant="body" tone="bone" testID="src-page-sync" />
            </View>
          </View>
        ) : wrong ? (
          <Text variant="body" style={{ marginTop: gap }} testID="src-page-sync">
            {wrong}
          </Text>
        ) : null}
        {failed === 'blocked-here' || failed === 'app-only' ? (
          <View style={{ marginTop: u.size(12, 24) }}>
            <AppButton testID="src-app" />
          </View>
        ) : null}
        {account ? (
          <Text
            variant="caption"
            tone={account.expired ? 'bone' : 'ash'}
            style={{ marginTop: gap }}
            testID="src-page-account"
          >
            {[
              account.expires
                ? (account.expired ? t.expired : t.expires).replace('{date}', dayText(account.expires, lang))
                : '',
              account.connections ? plural(account.connections, lang, { one: t.connection, other: t.connections }) : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        ) : null}
      </View>
      <Group>
        <Line
          label={t.use}
          checked={entry.enabled}
          focusKey="src-use"
          testID="src-use"
          onPress={() => sources.setEnabled(id, !entry.enabled)}
        />
        {several || entry.owner ? (
          <ChoiceLine
            label={t.scopeLabel}
            shown={entry.owner ? t.scopeMe : t.scopeAll}
            id="src-scope"
            options={[
              { value: 'all', label: t.scopeAll },
              { value: 'me', label: t.scopeMe },
            ]}
            value={entry.owner ? 'me' : 'all'}
            onPick={(v) => sources.setOwner(id, v === 'me' ? profiles.now().id : undefined)}
          />
        ) : null}
        {source?.sync ? (
          <Line
            label={t.refresh}
            value={updated || undefined}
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
          <Line label={t.refresh} dim={updating} focusKey="src-update" testID="src-update" onPress={update} />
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
          label={entry.kind === 'plex' ? t.signInAgain : KIND_FORM[entry.kind].fields.length ? t.editLink : t.link}
          chevron
          focusKey="src-edit"
          testID="src-edit"
          onPress={() => go({ page: 'edit', id }, 'src-edit')}
        />
        {pos >= 0 && plays.length > 1 ? (
          <ChoiceLine
            label={t.order}
            shown={t.orderOf.replace('{i}', String(pos + 1)).replace('{n}', String(plays.length))}
            id="src-order"
            options={plays.map((e, j) => ({
              value: String(j),
              label: (j === pos ? t.orderHere : j < pos ? t.orderBefore : t.orderAfter)
                .replace('{nth}', t.nth(j + 1))
                .replace('{name}', e.name),
            }))}
            value={String(pos)}
            onPick={(v) => sources.move(id, Number(v))}
          />
        ) : null}
      </Group>
      {source && (source.guide || source.setGuide) ? <Section label={t.guideSection} /> : null}
      {source?.setGuide && said ? (
        <Text
          variant="body"
          tone="bone"
          style={{ marginBottom: u.size(6, 10), marginHorizontal: u.size(4, 8) }}
          testID="src-guide-status"
        >
          {said}
        </Text>
      ) : null}
      <Group>
        {source?.setGuide ? (
          <Line
            label={t.guideLink}
            value={guideStatus && t.guideLinkValue[guideStatus.from]}
            chevron
            focusKey="src-guide"
            testID="src-guide"
            onPress={() => setOverlay('guide')}
          />
        ) : null}
        {source?.setGuideShift ? (
          <ChoiceLine
            label={t.shift}
            shown={shiftLabel(shift, t.shiftNone, lang)}
            id="src-shift"
            options={SHIFT_STEPS.map((m) => ({ value: String(m), label: shiftLabel(m, t.shiftNone, lang) }))}
            value={String(shift)}
            onPick={(v) => {
              setShift(Number(v));
              void sources.setGuideShift(id, Number(v)).catch(() => undefined);
            }}
          />
        ) : null}
      </Group>
      {source?.channels ? (
        <View style={{ marginTop: u.size(16, 32) }}>
          <Line
            label={t.groups}
            value={groupsValue}
            chevron
            focusKey="src-groups"
            testID="src-groups"
            onPress={() => go({ page: 'groups', id }, 'src-groups')}
          />
        </View>
      ) : null}
      <View style={{ marginTop: u.size(24, 48), alignItems: u.stacked ? 'stretch' : 'flex-start' }}>
        <Button label={t.removeSource} focusKey="src-remove" testID="src-remove" onPress={() => setOverlay('remove')} />
      </View>
      {overlay === 'rename' ? (
        <NameDialog
          id="rename"
          title={t.renameTitle}
          label={t.name}
          name={entry.name}
          onSave={(n) => sources.rename(id, n)}
          onClose={close}
        />
      ) : null}
      {overlay === 'guide' && source ? (
        <GuideDialog t={t} source={source} status={guideStatus} onClose={close} />
      ) : null}
      {/* The Sources page then gives the focus to the row that took its place, or to Add. */}
      {overlay === 'remove' ? (
        <Confirm
          id="remove"
          title={t.removeTitle.replace('{name}', entry.name)}
          body={t.removeBody}
          confirm={t.removeGo}
          onConfirm={() => {
            nav.back();
            void sources.remove(id).catch(() => undefined);
            toast(t.removed.replace('{name}', entry.name));
          }}
          onClose={close}
        />
      ) : null}
      {overlay === 'setup' ? <SetUpDialog t={t} entry={entry} onClose={close} /> : null}
    </Page>
  );
}

const NO_ENTRIES: readonly SourceEntry[] = [];

/** An empty state inside a scrolling Settings page: centred across, a little below the header (a scroll view has no
 *  height to centre in). */
const pageEmpty = (u: Ui) => ({ paddingTop: u.size(40, 80) });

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
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const ctl = useMemo(() => new AbortController(), []);
  useEffect(() => () => ctl.abort(), [ctl]);
  const [page] = useLoaded(() => sources.open(entry).then((s) => s.configure?.()), [entry]);
  const save = (url = link): void => {
    const v = url.trim();
    if (busy) return;
    if (!v) {
      setError(t.errors.empty);
      return;
    }
    setBusy(true);
    setError(undefined);
    sources.add({ url: v, kind: entry.kind }, ctl.signal, { replace: entry.id }).then(
      (r) => {
        if (ctl.signal.aborted) return;
        setBusy(false);
        if ('needs' in r) {
          setError(t.errors['not-a-source']);
          return;
        }
        toast(t.saved.replace('{name}', entry.name), 'success');
        onClose();
      },
      (e: unknown) => {
        if (ctl.signal.aborted) return;
        setBusy(false);
        setError(t.errors[reasonOf(e)]);
      },
    );
  };
  const tv = platform.isTV;
  const side = u.size(160, 240);
  return (
    <Dialog
      title={t.setUpTitle.replace('{name}', entry.name)}
      focusKey="setup-dialog"
      initialFocus={tv ? 'setup-link' : 'setup-open'}
      onClose={onClose}
      testID="setup-dialog"
    >
      {tv ? (
        <Text variant="body" tone="ash" style={{ marginBottom: u.size(12, 24) }}>
          {t.setUpBodyTv}
        </Text>
      ) : null}
      {tv && page ? (
        <View style={{ alignItems: 'center', marginBottom: u.size(12, 24) }}>
          <QrCode text={page} side={side} label={t.setUpOpen} testID="setup-qr" />
        </View>
      ) : null}
      {!tv ? (
        <View style={{ alignItems: u.stacked ? 'stretch' : 'flex-start', marginBottom: u.size(12, 24) }}>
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
        focusKey="setup-link"
        testID="setup-link"
        then="setup-save"
        error={error}
      />
      <DialogActions>
        <Button
          primary
          label={busy ? t.checking : t.save}
          disabled={busy}
          focusKey="setup-save"
          testID="setup-save"
          onPress={() => save()}
        />
        {platform.phoneInput ? (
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
        ) : null}
        <Button label={t.cancel} focusKey="setup-cancel" testID="setup-cancel" onPress={onClose} />
      </DialogActions>
    </Dialog>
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
  const save = (typed = url): void => {
    const link = typed.trim();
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
        hideLabel
        value={url}
        onChangeText={(v) => {
          setUrl(v);
          setBad(false);
        }}
        keyboard="url"
        placeholder="http://"
        autoFocus
        focusKey="guide-input"
        testID="guide-input"
        then="guide-save"
        error={bad ? t.guideBad : undefined}
      />
      <DialogActions>
        <Button primary label={t.save} focusKey="guide-save" testID="guide-save" onPress={() => save()} />
        <PhoneInput
          title={t.guideDialog}
          fields={[{ id: 'url', label: t.guideLink, url: true }]}
          onValues={(v) => {
            if (!v.url) return;
            setUrl(v.url);
            save(v.url);
          }}
          focusKey="guide-phone"
        />
        {!status || status.from === 'user' ? (
          <Button
            label={status && !status.own ? t.guideRemove : t.guideReset}
            focusKey="guide-reset"
            testID="guide-reset"
            onPress={() => apply('')}
          />
        ) : null}
        <Button label={t.cancel} focusKey="guide-cancel" testID="guide-cancel" onPress={onClose} />
      </DialogActions>
    </Dialog>
  );
}

// ── Channel groups ──

type GroupsState = 'loading' | 'error' | 'ready';

/** A source's groups as the user arranged them, from its channel list's header (the channels stay in storage): read
 *  again after each of its syncs and on `retry`; none for a source without channels. */
function useGroupRows(
  source: Source | undefined,
  id: string,
  syncing: boolean,
): { state: GroupsState; rows: GroupRow[]; retry(): void } {
  const [data, setData] = useState<{ state: GroupsState; channels?: ChannelList }>({ state: 'loading' });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!source?.channels || syncing) return undefined;
    const c = new AbortController();
    source.channels(c.signal).then(
      (channels) => {
        if (!c.signal.aborted) setData({ state: 'ready', channels });
      },
      () => {
        if (!c.signal.aborted) setData({ state: 'error' });
      },
    );
    return () => c.abort();
  }, [source, syncing, tries]);
  const retry = useCallback(() => setTries((n) => n + 1), []);
  const prefs = useSettings((s) => s.groups[id]);
  const adult = useAdultShown();
  const rows = useMemo(() => groupRows(data.channels, prefs, adult), [data.channels, prefs, adult]);
  return { state: source && !source.channels ? 'ready' : data.state, rows, retry };
}

export function GroupsPage({ id }: { id: string }): ReactElement {
  const frame = useFrame();
  const { u } = frame;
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
  const itemHeight = u.size(64, 104);
  // Half above a row, half under it, each as much as the focus ring takes (a cell clips it).
  const rowGap = 2 * u.size(4, 8);
  const pad = u.size(16, 32);

  const toggle = useCallback((g: GroupRow) => settings.editGroups(id, (p) => toggleHidden(p, g.name)), [id]);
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
            top: rowGap / 2,
            bottom: rowGap / 2,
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
    settings.editGroups(id, () => ({ ...prefs, order }));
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
      <Pulse style={{ paddingHorizontal: u.gutter }}>
        {[0, 1, 2].map((i) => (
          <Skel key={i} w="100%" h={itemHeight - rowGap} r={u.radius.panel} style={{ marginBottom: rowGap }} />
        ))}
      </Pulse>
    );
  else if (groups.state === 'error')
    body = (
      <View>
        {line(t.groupsError)}
        <View style={{ paddingHorizontal: u.gutter, marginTop: u.size(16, 32), flexDirection: 'row' }}>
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
  else if (!shown.length) body = line(q.trim() ? t.groupsNone : t.groupsEmpty);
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
        radius={u.radius.panel}
        end={frame.bottom}
        testID="groups-list"
      />
    );
  return (
    <Page
      header={{
        title: t.groups,
        subtitle: entry.name,
        right: customised ? (
          <Button label={t.resetAll} focusKey="groups-reset" testID="groups-reset" onPress={() => setReset(true)} />
        ) : undefined,
      }}
      list
      testID="groups-page"
    >
      {filter ? (
        <View style={{ paddingHorizontal: u.gutter, paddingTop: u.size(4, 8) }}>
          <TextField
            label={t.groupsFilter}
            value={q}
            onChangeText={setQ}
            focusKey="groups-filter"
            testID="groups-filter"
          />
        </View>
      ) : null}
      {body}
      {open ? (
        <Sheet title={open.name} focusKey="grp-sheet" onClose={() => setOpen(undefined)} testID="grp-sheet">
          <Line
            label={open.hidden ? t.show : t.hide}
            focusKey="grp-hide"
            testID="grp-hide"
            onPress={() => {
              setOpen(undefined);
              toggle(open);
            }}
          />
          {q.trim() ? null : (
            <>
              <Line label={t.moveTop} focusKey="grp-top" testID="grp-top" onPress={() => move(open, 'top')} />
              <Line label={t.moveUp} focusKey="grp-up" testID="grp-up" onPress={() => move(open, -1)} />
              <Line label={t.moveDown} focusKey="grp-down" testID="grp-down" onPress={() => move(open, 1)} />
            </>
          )}
        </Sheet>
      ) : null}
      {reset ? (
        <Confirm
          id="groups-reset"
          title={t.resetAllTitle.replace('{name}', entry.name)}
          body={t.resetAllBody}
          confirm={t.resetAll}
          onConfirm={() => settings.editGroups(id, resetGroups)}
          onClose={() => setReset(false)}
        />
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
        ...surface(color),
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="body" tone={item.hidden ? 'ash' : 'bone'} numberOfLines={1} style={font('500')}>
          {item.name}
        </Text>
        <Text variant="caption" tone="ash" numberOfLines={1}>
          {count}
        </Text>
      </View>
      {u.tv ? (
        // OK opens its sheet: a switch would not turn.
        <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: lineStyles(u).gap }}>
          {item.hidden ? (
            <Text variant="body" tone="ash" style={{ marginRight: lineStyles(u).gap / 2 }}>
              {t.groupHidden}
            </Text>
          ) : null}
          <Icon name="chevron-right" size={lineStyles(u).chevron} color={color.ash} />
        </View>
      ) : (
        <View style={{ marginLeft: lineStyles(u).gap }}>
          <Switch on={!item.hidden} />
        </View>
      )}
      <Ring u={u} radius={u.radius.panel} on={focused} />
    </View>
  );
});
