// Settings sections beyond Sources (DESIGN §5.3 STRETCH): EPG sources and offsets, metadata providers, parental PIN,
// groups (hide/rename/reorder/lock), player preferences, diagnostics, About. Each renders only while its tab is open.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { redactForLog } from '@tuo/source-core';
import type { GroupPrefs, ListSourceEntry, MediaKind, MetaProviderEntry, SourceId } from '../../contracts';
import { hiddenIn, isBlocked, lockNow, useAccess } from '../../data/access';
import { useServices } from '../../services';
import { findByNumber } from '../live/channels';
import { useSyncStatus } from '../movies/hooks';
import { categoryList } from './categories';
import { Button, Choice, FocusGroup, Heading, Label, Panel, Para, Row, TextField, Toggle, useControls } from './controls';
import { downloadText } from '../../platform/download';
import { formatTime } from './model';
import { PIN_RE, pinGate } from './pin';
import { PREF, knownSecrets, settingsBackendOf, type LoadedDiagnostics } from './prefs';
import type { SettingsBackend } from './prefs';
import { fieldLabel, strings } from './strings';
import { fmt } from '../text';
import type { SettingsStrings } from './strings';

/** A public setting, read again when its key or its saved value changes. Not for secrets: they are write-only. */
function useLocal<T>(backend: SettingsBackend, key: string, initial: T): [T, (v: T) => void] {
  const v = useSyncExternalStore(
    useCallback((cb: () => void) => backend.on((k) => { if (k === key) cb(); }), [backend, key]),
    () => backend.get<T | null>(key),
  );
  return [v === undefined || v === null ? initial : v, (n: T) => { void backend.set(key, n); }];
}
/** How many of these secrets are saved. They are read after the app starts, so it can change while the screen is open. */
function useSavedSecrets(backend: SettingsBackend, keys: readonly string[]): number {
  return useSyncExternalStore(
    useCallback((cb: () => void) => backend.on(cb), [backend]),
    () => keys.filter((k) => backend.secrets.has(k)).length,
  );
}

// ── EPG ───────────────────────────────────────────────────────────────────

const OFFSET_STEP = 30, OFFSET_MAX = 12 * 60;
const clampOffset = (n: number) => Math.max(-OFFSET_MAX, Math.min(OFFSET_MAX, n));

function OffsetControl(p: { label: string; value: number; onChange: (n: number) => void; testID: string; s: SettingsStrings }) {
  return (
    <View testID={p.testID}>
      <Label>{`${p.label}: ${fmt(p.s.minutes, { n: p.value > 0 ? `+${p.value}` : p.value })}`}</Label>
      <Row>
        <Button testID={`${p.testID}-minus`} label="−30" onPress={() => p.onChange(clampOffset(p.value - OFFSET_STEP))} />
        <Button testID={`${p.testID}-plus`} label="+30" onPress={() => p.onChange(clampOffset(p.value + OFFSET_STEP))} />
      </Row>
    </View>
  );
}

/** The offsets of one source. Keyed by it: another source starts with its own values, and no channel chosen. */
function EpgOffsets({ source }: { source: SourceId }) {
  const services = useServices();
  const { data, locale } = services;
  const s = strings[locale];
  const backend = settingsBackendOf(services);
  const [srcOffset, setSrcOffset] = useLocal<number>(backend, PREF.epgOffsetSource(source), 0);
  const [chOffsets, setChOffsets] = useLocal<Record<string, number>>(backend, PREF.epgOffsetChannels(source), {});
  const [chNum, setChNum] = useState('');
  const [found, setFound] = useState<{ rid?: string; msg: string } | undefined>();
  const asked = useRef(0);
  const findChannel = async () => {
    const id = ++asked.current;
    const none = () => setFound({ msg: s.epgChannelNotFound });
    setFound(undefined);
    const n = Number(chNum.trim());
    const sec = data.section(source, 'live');
    if (!sec || !sec.num || !Number.isInteger(n) || n <= 0) { none(); return; }
    // Live's lookup. Behind the parental PIN a channel has no number: another row with the same one answers.
    const idx = findByNumber('provider', n, sec, [], hiddenIn(data, source, sec).blocked);
    if (idx === undefined) { none(); return; }
    const row = await data.row(source, 'live', idx);
    if (id !== asked.current) return;
    if (isBlocked(data, source, 'live', idx)) { none(); return; }
    setFound({ rid: String(row.ref.rid), msg: row.name });
  };
  const rid = found?.rid;
  return (
    <>
      <Panel><OffsetControl testID="epg-offset-source" label={s.epgOffsetSource} value={srcOffset} onChange={setSrcOffset} s={s} /></Panel>
      <Panel>
        <Heading>{s.epgOffsetChannel}</Heading>
        <TextField testID="epg-channel-number" label={s.epgChannelNumber} value={chNum} onChangeText={setChNum} keyboard="numeric" onSubmit={() => { void findChannel(); }} />
        <Row><Button testID="epg-channel-find" label={s.confirm} onPress={() => { void findChannel(); }} /></Row>
        {found ? <Para tone={rid !== undefined ? 'dim' : 'err'} testID="epg-channel-msg">{found.msg}</Para> : null}
        {found && rid !== undefined ? (
          <OffsetControl testID="epg-offset-channel" label={found.msg} value={chOffsets[rid] || 0} s={s}
            onChange={(n) => { const o = { ...chOffsets }; if (n) o[rid] = n; else delete o[rid]; setChOffsets(o); }} />
        ) : null}
      </Panel>
    </>
  );
}

export function EpgSection() {
  const services = useServices();
  const { data, locale } = services;
  const s = strings[locale];
  const backend = settingsBackendOf(services);
  useSyncStatus(data);                                    // the source can change while this is open
  const [urls, setUrls] = useLocal<readonly string[]>(backend, PREF.epgUrls, NO_URLS);
  const [draft, setDraft] = useState('');
  const source = data.activeSource();
  return (
    <FocusGroup testID="settings-epg">
      <Panel>
        <Heading>{s.epgUrls}</Heading>
        {urls.map((u, i) => (
          <Row key={`${i}`}>
            <Label>{String(redactForLog(u, []))}</Label>
            <Button testID={`epg-url-${i}-remove`} label={s.remove} small onPress={() => setUrls(urls.filter((_, j) => j !== i))} />
          </Row>
        ))}
        <TextField testID="epg-url-new" label={s.epgUrlLabel} placeholder="https://" value={draft} onChangeText={setDraft} keyboard="url" />
        <Row>
          <Button testID="epg-url-add" label={s.epgAddUrl} onPress={() => { const u = draft.trim(); if (/^https?:\/\//i.test(u)) { setUrls([...urls, u]); setDraft(''); } }} />
        </Row>
      </Panel>
      {source ? <EpgOffsets key={source} source={source} /> : <Para tone="dim">{s.noActiveSource}</Para>}
    </FocusGroup>
  );
}
const NO_URLS: readonly string[] = [];

// ── metadata ──────────────────────────────────────────────────────────────

function disclosureOf(e: MetaProviderEntry, s: SettingsStrings): string | undefined {
  if (e.id === 'cinemeta') return s.cinemetaDisclosure;
  return e.descriptor.disclosure;
}
export function attributionOf(e: MetaProviderEntry, s: SettingsStrings): string | undefined {
  if (e.id === 'tmdb') return s.tmdbAttribution;
  return e.descriptor.attribution;
}

/** A write-only secret: masked after save, never echoed back (only "Saved (hidden)"). `has`: one is saved; it can be read
 *  while this is open, and then the empty field goes, unless it is being used to replace it or already typed in. */
function SecretSetting(p: { backend: SettingsBackend; skey: string; has: boolean; label: string; testID: string; s: SettingsStrings; onChange: () => void }) {
  const [draft, setDraft] = useState('');
  const [replacing, setReplacing] = useState(false);
  if (p.has && !replacing && !draft) {
    return (
      <View testID={p.testID}>
        <Label testID={`${p.testID}-masked`}>{`${p.label}: •••••••• ${p.s.secretSaved}`}</Label>
        <Row>
          <Button testID={`${p.testID}-replace`} label={p.s.replace} onPress={() => setReplacing(true)} />
          <Button testID={`${p.testID}-clear`} tone="danger" label={p.s.clear} onPress={() => { void p.backend.secrets.del(p.skey).then(p.onChange); }} />
        </Row>
      </View>
    );
  }
  return (
    <View testID={p.testID}>
      <TextField testID={`${p.testID}-input`} label={p.label} value={draft} onChangeText={setDraft} secret />
      <Row>
        <Button testID={`${p.testID}-save`} label={p.s.save} onPress={() => {
          const v = draft.trim();
          if (!v) return;
          void p.backend.secrets.set(p.skey, v).then(() => { setDraft(''); setReplacing(false); p.onChange(); });
        }} />
        {p.has ? <Button testID={`${p.testID}-cancel`} label={p.s.cancel} onPress={() => { setDraft(''); setReplacing(false); }} /> : null}
      </Row>
    </View>
  );
}

/** What a provider needs and which language it has, in one line. */
export function metaSummary(e: MetaProviderEntry, s: SettingsStrings): string | undefined {
  return e.id === 'tmdb' ? s.tmdbSummary : e.id === 'cinemeta' ? s.cinemetaSummary : e.descriptor.needsKey ? s.metaKeyNeeded : undefined;
}

/** One metadata provider: opt-in with disclosure (Cinemeta, U8: off until accepted), keys (TMDB), enable toggle. */
export function MetaProviderRow(p: { entry: MetaProviderEntry; locale?: 'it' | 'en' }) {
  const services = useServices();
  const s = strings[p.locale || services.locale];
  const backend = settingsBackendOf(services);
  const e = p.entry;
  const d = e.descriptor;
  const [accepted, setAccepted] = useLocal<boolean>(backend, PREF.metaAccepted(e.id), false);
  const [enabled, setEnabled] = useLocal<boolean>(backend, PREF.metaEnabled(e.id), false);
  const secretKey = (k: string) => PREF.metaSecret(e.id, k);
  const keysSaved = useSavedSecrets(backend, d.secrets.map(secretKey)) === d.secrets.length;
  const disclosure = disclosureOf(e, s), summary = metaSummary(e, s);
  const canEnable = (!d.optIn || accepted) && (!d.needsKey || keysSaved);
  return (
    <Panel testID={`meta-${e.id}`}>
      <Heading>{d.label}</Heading>
      {summary ? <Para testID={`meta-${e.id}-summary`}>{summary}</Para> : null}
      {disclosure ? <Para tone="dim" testID={`meta-${e.id}-disclosure`}>{disclosure}</Para> : null}
      {d.secrets.map((k) => {
        const f = d.settings.find((x) => x.key === k);
        return <SecretSetting key={k} backend={backend} skey={secretKey(k)} has={backend.secrets.has(secretKey(k))} label={fieldLabel(s, k, f ? f.label : k)} testID={`meta-${e.id}-${k}`} s={s}
          // A saved key turns the provider on, a removed one turns it off.
          onChange={() => setEnabled(d.secrets.every((x) => backend.secrets.has(secretKey(x))))} />;
      })}
      {d.optIn && !accepted ? (
        <Row><Button testID={`meta-${e.id}-accept`} tone="primary" label={s.metaAccept} onPress={() => { setAccepted(true); setEnabled(true); }} /></Row>
      ) : (
        <Toggle testID={`meta-${e.id}-enabled`} label={fmt(s.metaEnable, { label: d.label })} value={enabled && canEnable} onText={s.on} offText={s.off} disabled={!canEnable} onChange={setEnabled} />
      )}
    </Panel>
  );
}

/** A list service (MDBList): on from the start, as the rows it fills need no choice of their own. */
function ListSourceRow({ entry }: { entry: ListSourceEntry }) {
  const services = useServices();
  const s = strings[services.locale];
  const [enabled, setEnabled] = useLocal<boolean>(settingsBackendOf(services), PREF.metaEnabled(entry.id), true);
  return (
    <Panel testID={`lists-${entry.id}`}>
      <Heading>{entry.label}</Heading>
      <Para>{s.listsSummary}</Para>
      <Para tone="dim" testID={`lists-${entry.id}-disclosure`}>{s.listsDisclosure}</Para>
      <Toggle testID={`lists-${entry.id}-enabled`} label={fmt(s.metaEnable, { label: entry.label })} value={enabled} onText={s.on} offText={s.off} onChange={setEnabled} />
    </Panel>
  );
}

export function MetaSection() {
  const { plugins, locale } = useServices();
  const s = strings[locale];
  return (
    <FocusGroup testID="settings-meta">
      {plugins.meta.length ? <Para tone="dim">{s.metaIntro}</Para> : null}
      {plugins.meta.length ? plugins.meta.map((e) => <MetaProviderRow key={e.id} entry={e} />) : <Para tone="dim">{s.metaNone}</Para>}
      {(plugins.lists ?? []).map((e) => <ListSourceRow key={e.id} entry={e} />)}
    </FocusGroup>
  );
}

export function AboutSection() {
  const { plugins, locale } = useServices();
  const s = strings[locale];
  return (
    <FocusGroup testID="settings-about">
      {plugins.meta.map((e) => {
        const a = attributionOf(e, s), dis = disclosureOf(e, s);
        return (a || dis) ? (
          <Panel key={e.id}>
            <Heading>{e.descriptor.label}</Heading>
            {a ? <Para testID={`about-${e.id}-attribution`}>{a}</Para> : null}
            {dis ? <Para tone="dim">{dis}</Para> : null}
          </Panel>
        ) : null;
      })}
    </FocusGroup>
  );
}

// ── parental ──────────────────────────────────────────────────────────────

/** The unlock here (`p`) protects the PIN settings while Settings is open; it never opens the categories (data/access.ts). */
export function ParentalSection(p: { unlocked: boolean; setUnlocked: (v: boolean) => void }) {
  const services = useServices();
  const { data, locale } = services;
  const s = strings[locale];
  const [publicNeedsPin, setPublicNeedsPin] = useLocal<boolean>(settingsBackendOf(services), PREF.publicNeedsPin, true);
  const open = useAccess((a) => a.unlocked);
  const pin = data.user.pin;
  const gate = useMemo(() => pinGate(pin), [pin]);
  const [isSet, setIsSet] = useState(() => pin.isSet());
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ text: string; tone: 'ok' | 'err' } | undefined>();
  const unlocked = p.unlocked || !isSet;
  const unlock = async () => {
    const r = await gate.verify(current.trim());
    setCurrent('');
    if (r.ok) { p.setUnlocked(true); setMsg(undefined); return; }
    if (r.reason === 'locked') setMsg({ tone: 'err', text: fmt(s.pinLocked, { time: formatTime(r.until, locale) }) });
    else if (r.reason === 'format') setMsg({ tone: 'err', text: s.pinFormat });
    else setMsg({ tone: 'err', text: fmt(s.pinWrong, { left: r.left }) });
  };
  const save = async () => {
    const v = next.trim();
    if (!PIN_RE.test(v)) { setMsg({ tone: 'err', text: s.pinFormat }); return; }
    await pin.set(v);
    setNext(''); setIsSet(true); p.setUnlocked(true);
    setMsg({ tone: 'ok', text: s.pinSaved });
  };
  const remove = () => {
    lockNow();
    void pin.clear().then(() => { setIsSet(false); p.setUnlocked(false); setMsg({ tone: 'ok', text: s.pinRemoved }); });
  };
  const lockAgain = () => { lockNow(); p.setUnlocked(false); setMsg({ tone: 'ok', text: s.lockedAgain }); };
  return (
    <FocusGroup testID="settings-parental">
      {!unlocked ? (
        <Panel>
          <Para>{s.pinUnlock}</Para>
          <TextField testID="pin-current" label={s.pinCurrent} value={current} onChangeText={setCurrent} secret keyboard="numeric" onSubmit={() => { void unlock(); }} />
          <Row><Button testID="pin-unlock" label={s.pinOk} onPress={() => { void unlock(); }} /></Row>
        </Panel>
      ) : (
        <Panel>
          <TextField testID="pin-new" label={s.pinNew} value={next} onChangeText={setNext} secret keyboard="numeric" />
          <Row>
            <Button testID="pin-save" label={isSet ? s.pinChange : s.pinSet} onPress={() => { void save(); }} />
            {isSet ? <Button testID="pin-remove" tone="danger" label={s.pinRemove} onPress={remove} /> : null}
          </Row>
          <Toggle testID="parental-public" label={s.publicNeedsPin} value={publicNeedsPin} onText={s.on} offText={s.off} disabled={!isSet} onChange={setPublicNeedsPin} />
        </Panel>
      )}
      {/* Also before the PIN is typed here, while the categories are open. */}
      {isSet && (p.unlocked || open) ? <Row><Button testID="parental-lock" label={s.lockAgain} onPress={lockAgain} /></Row> : null}
      {msg ? <Para tone={msg.tone} testID="pin-msg">{msg.text}</Para> : null}
    </FocusGroup>
  );
}

// ── groups ────────────────────────────────────────────────────────────────

const PAGE = 20; // focusables registered at once stay bounded on TV
const KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];

export function GroupsSection(p: { unlocked: boolean }) {
  const { data, locale } = useServices();
  useSyncStatus(data);                                    // the source can change while this is open
  const source = data.activeSource();
  return source ? <Groups key={source} source={source} unlocked={p.unlocked} /> : <Para tone="dim">{strings[locale].noActiveSource}</Para>;
}

/** The groups of one source. Keyed by it: the choices of one are never saved for another. */
function Groups(p: { source: SourceId; unlocked: boolean }) {
  const { source } = p;
  const { data, locale } = useServices();
  const s = strings[locale];
  const [kind, setKind] = useState<MediaKind>('live');
  const [page, setPage] = useState(0);
  const [renaming, setRenaming] = useState<string | undefined>();
  const [draft, setDraft] = useState('');
  const [prefs, setPrefs] = useState<GroupPrefs>(() => data.user.groups(source));
  useEffect(() => { setPrefs(data.user.groups(source)); }, [data, source]);
  const sec = data.section(source, kind);
  const cats = sec ? categoryList(sec.categories, prefs) : [];
  const pages = Math.max(1, Math.ceil(cats.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const update = (next: GroupPrefs) => { setPrefs(next); void data.user.setGroups(source, next); };
  const toggleIn = (list: readonly string[], rid: string) => (list.indexOf(rid) >= 0 ? list.filter((x) => x !== rid) : [...list, rid]);
  const move = (i: number, delta: number) => {
    const j = i + delta;
    if (j < 0 || j >= cats.length) return;
    const order = cats.map((x) => x.c.rid);
    const t = order[i]!; order[i] = order[j]!; order[j] = t;
    update({ ...prefs, order });
  };
  const pinSet = data.user.pin.isSet();
  const kindName = (k: MediaKind) => (k === 'live' ? s.kindLive : k === 'movie' ? s.kindMovie : s.kindSeries);
  return (
    <FocusGroup testID="settings-groups">
      <Choice testID="groups-kind" label={s.groupsKind} value={kind} options={KINDS} display={(k) => kindName(k as MediaKind)} onChange={(k) => { setKind(k as MediaKind); setPage(0); }} />
      {!pinSet ? <Para tone="dim">{s.pinNeeded}</Para> : null}
      {cats.slice(cur * PAGE, cur * PAGE + PAGE).map(({ c, i: cat, name: shown }, k) => {
        const i = cur * PAGE + k;
        const hidden = prefs.hidden.indexOf(c.rid) >= 0, locked = prefs.locked.indexOf(c.rid) >= 0;
        // Until the PIN is entered here, the name of a locked or adult group is not shown, nor put in the rename field.
        const masked = !p.unlocked && (locked || !!c.adult);
        const name = masked ? s.lockedGroup : shown;
        const tags = [hidden ? s.hidden : '', locked ? s.locked : ''].filter(Boolean).join(', ');
        return (
          <Panel key={cat} testID={`group-${c.rid}`}>
            <Label>{tags ? `${name} (${tags})` : name}</Label>
            {renaming === c.rid && !masked ? (
              <View>
                <TextField testID={`group-${c.rid}-name`} label={s.rename} value={draft} onChangeText={setDraft} />
                <Row>
                  <Button testID={`group-${c.rid}-name-save`} label={s.save} onPress={() => {
                    const renamed: Record<string, string> = { ...prefs.renamed };
                    const v = draft.trim();
                    if (v && v !== c.name) renamed[c.rid] = v; else delete renamed[c.rid];
                    update({ ...prefs, renamed }); setRenaming(undefined);
                  }} />
                  <Button label={s.cancel} onPress={() => setRenaming(undefined)} />
                </Row>
              </View>
            ) : (
              <Row>
                <Button small testID={`group-${c.rid}-hide`} label={hidden ? s.show : s.hide} onPress={() => update({ ...prefs, hidden: toggleIn(prefs.hidden, c.rid) })} />
                <Button small testID={`group-${c.rid}-lock`} label={locked ? s.unlock : s.lock} disabled={!pinSet || (locked && !p.unlocked)}
                  onPress={() => update({ ...prefs, locked: toggleIn(prefs.locked, c.rid) })} />
                <Button small testID={`group-${c.rid}-rename`} label={s.rename} disabled={masked} onPress={() => { setDraft(name); setRenaming(c.rid); }} />
                <Button small testID={`group-${c.rid}-up`} label={s.moveUp} disabled={i === 0} onPress={() => move(i, -1)} />
                <Button small testID={`group-${c.rid}-down`} label={s.moveDown} disabled={i === cats.length - 1} onPress={() => move(i, 1)} />
              </Row>
            )}
          </Panel>
        );
      })}
      {pages > 1 ? (
        <Row>
          <Button testID="groups-prev" label="‹" disabled={cur === 0} onPress={() => setPage(cur - 1)} />
          <Label>{`${cur + 1} / ${pages}`}</Label>
          <Button testID="groups-next" label="›" disabled={cur >= pages - 1} onPress={() => setPage(cur + 1)} />
        </Row>
      ) : null}
    </FocusGroup>
  );
}

// ── player ────────────────────────────────────────────────────────────────

const LANGS = ['auto', 'it', 'en', 'de', 'fr', 'es'] as const;

export function PlayerSection() {
  const services = useServices();
  const s = strings[services.locale];
  const backend = settingsBackendOf(services);
  const [previews, setPreviews] = useLocal<boolean>(backend, PREF.previews, false);
  const [audio, setAudio] = useLocal<string>(backend, PREF.audioLang, 'auto');
  const [sub, setSub] = useLocal<string>(backend, PREF.subLang, 'off');
  const lang = (v: string) => (v === 'auto' ? s.auto : v === 'off' ? s.off : (s as Record<string, string>)[`lang_${v}`] || v);
  return (
    <FocusGroup testID="settings-player">
      <Toggle testID="player-previews" label={s.previews} value={previews} onText={s.on} offText={s.off} onChange={setPreviews} />
      <Choice testID="player-audio" label={s.audioLang} value={audio} options={LANGS} display={lang} onChange={setAudio} />
      <Choice testID="player-sub" label={s.subLang} value={sub} options={['off', ...LANGS]} display={lang} onChange={setSub} />
    </FocusGroup>
  );
}

// ── diagnostics ───────────────────────────────────────────────────────────

const DIAG_LINES = 300;
/** The log as shown and exported: already redacted by the data layer; here redactForLog redacts the URLs again and masks
 *  this session's secrets, which the worker may not have seen. */
export function diagnosticsLines(log: readonly string[]): string[] {
  const secrets = knownSecrets();
  return log.slice(-DIAG_LINES).map((l) => String(redactForLog(String(l), secrets)));
}

export function DiagnosticsSection() {
  const { diagnostics, locale } = useServices();
  const s = strings[locale];
  const { u, st } = useControls();
  // The log is in the worker: read once, when this opens. The export is what is shown: a download has to start inside the
  // click, without waiting for an answer.
  const load = (diagnostics as Partial<LoadedDiagnostics>).load;
  const [log, setLog] = useState<readonly string[] | undefined>(() => (load ? undefined : diagnostics.log()));
  useEffect(() => {
    if (!load) return;
    let live = true;
    load().then((l) => { if (live) setLog(l); }, () => { if (live) setLog([]); });
    return () => { live = false; };
  }, [load]);
  const lines = log && diagnosticsLines(log);
  const [exported, setExported] = useState(false);
  return (
    <FocusGroup testID="settings-diagnostics">
      <Para tone="dim">{s.diagNote}</Para>
      {Platform.OS === 'web' ? (
        <Row>
          <Button testID="diag-export" label={exported ? s.diagExported : s.diagExport}
            disabled={!lines} onPress={() => { if (lines) setExported(downloadText('tuo-iptv-diagnostics.txt', lines.join('\n'))); }} />
        </Row>
      ) : null}
      <ScrollView style={{ maxHeight: Math.round(u.height * 0.6) }} testID="diag-log">
        {!lines ? null : lines.length ? <Text style={st.mono} selectable>{lines.join('\n')}</Text> : <Para tone="dim">{s.diagEmpty}</Para>}
      </ScrollView>
    </FocusGroup>
  );
}
