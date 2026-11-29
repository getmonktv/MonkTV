// Settings sections beyond Sources (DESIGN §5.3 STRETCH): EPG sources and offsets, metadata providers, parental PIN,
// groups (hide/rename/reorder/lock), player preferences, diagnostics, About. Each renders only while its tab is open.
import { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { redactForLog } from '@tuo/source-core';
import type { Category, GroupPrefs, MediaKind, MetaProviderEntry, SourceId } from '../../contracts';
import { hiddenIn, isBlocked, lockNow, useAccess } from '../../data/access';
import { useServices } from '../../services';
import { Button, Choice, FocusGroup, Heading, Para, TextField, Toggle, colors, styles } from './controls';
import { downloadText } from './download.web';
import { formatTime } from './model';
import { PIN_RE, pinGate } from './pin';
import { PREF, knownSecrets, settingsBackendOf } from './prefs';
import type { SettingsBackend } from './prefs';
import { fieldLabel, strings } from './strings';
import { fmt } from '../text';
import type { SettingsStrings } from './strings';

function useLocal<T>(backend: SettingsBackend, key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => { const x = backend.get<T>(key); return x === undefined ? initial : x; });
  return [v, (n: T) => { setV(n); void backend.set(key, n); }];
}

// ── EPG ───────────────────────────────────────────────────────────────────

const OFFSET_STEP = 30, OFFSET_MAX = 12 * 60;
const clampOffset = (n: number) => Math.max(-OFFSET_MAX, Math.min(OFFSET_MAX, n));

function OffsetControl(p: { label: string; value: number; onChange: (n: number) => void; testID: string; s: SettingsStrings }) {
  return (
    <View style={styles.row} testID={p.testID}>
      <Text style={{ color: colors.text, fontSize: 18, marginRight: 12 }}>{`${p.label}: ${fmt(p.s.minutes, { n: p.value > 0 ? `+${p.value}` : p.value })}`}</Text>
      <Button testID={`${p.testID}-minus`} label="−30" onPress={() => p.onChange(clampOffset(p.value - OFFSET_STEP))} />
      <Button testID={`${p.testID}-plus`} label="+30" onPress={() => p.onChange(clampOffset(p.value + OFFSET_STEP))} />
    </View>
  );
}

export function EpgSection() {
  const services = useServices();
  const { data, locale } = services;
  const s = strings[locale];
  const backend = settingsBackendOf(services);
  const [urls, setUrls] = useLocal<string[]>(backend, PREF.epgUrls, []);
  const [draft, setDraft] = useState('');
  const source = data.activeSource();
  const [srcOffset, setSrcOffset] = useLocal<number>(backend, PREF.epgOffsetSource(source || '-'), 0);
  const [chOffsets, setChOffsets] = useLocal<Record<string, number>>(backend, PREF.epgOffsetChannels(source || '-'), {});
  const [chNum, setChNum] = useState('');
  const [chRid, setChRid] = useState<string | undefined>();
  const [chMsg, setChMsg] = useState('');
  const findChannel = async () => {
    setChRid(undefined); setChMsg('');
    const n = Number(chNum.trim());
    const sec = source ? data.section(source, 'live') : undefined;
    if (!source || !sec || !sec.num || !Number.isInteger(n) || n <= 0) { setChMsg(s.epgChannelNotFound); return; }
    // Behind the parental PIN a channel has no number: another row with the same one answers.
    const { blocked } = hiddenIn(data, source, sec);
    const idx = sec.num.findIndex((x, i) => x === n && !(blocked && blocked[i]));
    if (idx < 0) { setChMsg(s.epgChannelNotFound); return; }
    const row = await data.row(source, 'live', idx);
    if (isBlocked(data, source, 'live', idx)) { setChMsg(s.epgChannelNotFound); return; }
    setChRid(String(row.ref.rid));
    setChMsg(row.name);
  };
  return (
    <FocusGroup testID="settings-epg">
      <Para>{s.epgUrls}</Para>
      {urls.map((u, i) => (
        <View key={`${i}`} style={styles.row}>
          <Text style={{ color: colors.text, fontSize: 16, marginRight: 12 }}>{String(redactForLog(u, []))}</Text>
          <Button testID={`epg-url-${i}-remove`} label={s.remove} onPress={() => setUrls(urls.filter((_, j) => j !== i))} />
        </View>
      ))}
      <TextField testID="epg-url-new" label={s.epgAddUrl} value={draft} onChangeText={setDraft} keyboard="url" />
      <View style={styles.row}>
        <Button testID="epg-url-add" label={s.epgAddUrl} onPress={() => { const u = draft.trim(); if (/^https?:\/\//i.test(u)) { setUrls([...urls, u]); setDraft(''); } }} />
      </View>
      {source ? (
        <View>
          <OffsetControl testID="epg-offset-source" label={s.epgOffsetSource} value={srcOffset} onChange={setSrcOffset} s={s} />
          <Para>{s.epgOffsetChannel}</Para>
          <TextField testID="epg-channel-number" label={s.epgChannelNumber} value={chNum} onChangeText={setChNum} keyboard="numeric" onSubmit={() => { void findChannel(); }} />
          <View style={styles.row}><Button testID="epg-channel-find" label={s.confirm} onPress={() => { void findChannel(); }} /></View>
          {chMsg ? <Para tone={chRid ? 'dim' : 'err'} testID="epg-channel-msg">{chMsg}</Para> : null}
          {chRid !== undefined ? (
            <OffsetControl testID="epg-offset-channel" label={chMsg} value={chOffsets[chRid] || 0} s={s}
              onChange={(n) => { const o = { ...chOffsets }; if (n) o[chRid] = n; else delete o[chRid]; setChOffsets(o); }} />
          ) : null}
        </View>
      ) : <Para tone="dim">{s.noActiveSource}</Para>}
    </FocusGroup>
  );
}

// ── metadata ──────────────────────────────────────────────────────────────

function disclosureOf(e: MetaProviderEntry, s: SettingsStrings): string | undefined {
  if (e.id === 'cinemeta') return s.cinemetaDisclosure;
  return e.descriptor.disclosure;
}
export function attributionOf(e: MetaProviderEntry, s: SettingsStrings): string | undefined {
  if (e.id === 'tmdb') return s.tmdbAttribution;
  return e.descriptor.attribution;
}

/** A write-only secret: masked after save, never echoed back (only "Saved (hidden)"). */
function SecretSetting(p: { backend: SettingsBackend; skey: string; label: string; testID: string; s: SettingsStrings; onChange?: () => void }) {
  const [has, setHas] = useState(() => p.backend.secrets.has(p.skey));
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState(!has);
  if (has && !editing) {
    return (
      <View style={styles.row} testID={p.testID}>
        <Text style={{ color: colors.text, fontSize: 18, marginRight: 12 }} testID={`${p.testID}-masked`}>{`${p.label}: •••••••• ${p.s.secretSaved}`}</Text>
        <Button testID={`${p.testID}-replace`} label={p.s.replace} onPress={() => setEditing(true)} />
        <Button testID={`${p.testID}-clear`} label={p.s.clear} onPress={() => { void p.backend.secrets.del(p.skey).then(() => { setHas(false); setEditing(true); if (p.onChange) p.onChange(); }); }} />
      </View>
    );
  }
  return (
    <View testID={p.testID}>
      <TextField testID={`${p.testID}-input`} label={p.label} value={draft} onChangeText={setDraft} secret />
      <View style={styles.row}>
        <Button testID={`${p.testID}-save`} label={p.s.save} onPress={() => {
          const v = draft.trim();
          if (!v) return;
          void p.backend.secrets.set(p.skey, v).then(() => { setDraft(''); setHas(true); setEditing(false); if (p.onChange) p.onChange(); });
        }} />
      </View>
    </View>
  );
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
  const [, setTick] = useState(0);
  const keysSaved = d.secrets.every((k) => backend.secrets.has(PREF.metaSecret(e.id, k)));
  const disclosure = disclosureOf(e, s);
  const canEnable = (!d.optIn || accepted) && (!d.needsKey || keysSaved);
  return (
    <View style={styles.panel} testID={`meta-${e.id}`}>
      <Heading>{d.label}</Heading>
      {disclosure ? <Para tone="dim" testID={`meta-${e.id}-disclosure`}>{disclosure}</Para> : null}
      {d.needsKey ? <Para tone="dim">{s.metaKeyNeeded}</Para> : null}
      {d.secrets.map((k) => {
        const f = d.settings.find((x) => x.key === k);
        return <SecretSetting key={k} backend={backend} skey={PREF.metaSecret(e.id, k)} label={fieldLabel(s, k, f ? f.label : k)} testID={`meta-${e.id}-${k}`} s={s}
          onChange={() => { setTick((t) => t + 1); // A saved key turns the provider on, a removed one turns it off.
            setEnabled(d.secrets.every((x) => backend.secrets.has(PREF.metaSecret(e.id, x)))); }} />;
      })}
      <View style={styles.row}>
        {d.optIn && !accepted ? (
          <Button testID={`meta-${e.id}-accept`} tone="primary" label={s.metaAccept} onPress={() => { setAccepted(true); setEnabled(true); }} />
        ) : (
          <Toggle testID={`meta-${e.id}-enabled`} label={fmt(s.metaEnable, { label: d.label })} value={enabled && canEnable} onText={s.on} offText={s.off} disabled={!canEnable} onChange={setEnabled} />
        )}
      </View>
    </View>
  );
}

export function MetaSection() {
  const { plugins, locale } = useServices();
  const s = strings[locale];
  return (
    <FocusGroup testID="settings-meta">
      {plugins.meta.length ? plugins.meta.map((e) => <MetaProviderRow key={e.id} entry={e} />) : <Para tone="dim">{s.metaNone}</Para>}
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
          <View key={e.id} style={styles.panel}>
            <Heading>{e.descriptor.label}</Heading>
            {a ? <Para testID={`about-${e.id}-attribution`}>{a}</Para> : null}
            {dis ? <Para tone="dim">{dis}</Para> : null}
          </View>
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
        <View>
          <Para>{s.pinUnlock}</Para>
          <TextField testID="pin-current" label={s.pinCurrent} value={current} onChangeText={setCurrent} secret keyboard="numeric" onSubmit={() => { void unlock(); }} />
          <View style={styles.row}><Button testID="pin-unlock" label={s.pinOk} onPress={() => { void unlock(); }} /></View>
        </View>
      ) : (
        <View>
          <TextField testID="pin-new" label={s.pinNew} value={next} onChangeText={setNext} secret keyboard="numeric" />
          <View style={styles.row}>
            <Button testID="pin-save" label={isSet ? s.pinChange : s.pinSet} onPress={() => { void save(); }} />
            {isSet ? <Button testID="pin-remove" tone="danger" label={s.pinRemove} onPress={remove} /> : null}
          </View>
          <View style={styles.row}>
            <Toggle testID="parental-public" label={s.publicNeedsPin} value={publicNeedsPin} onText={s.on} offText={s.off} disabled={!isSet} onChange={setPublicNeedsPin} />
          </View>
        </View>
      )}
      {/* Also before the PIN is typed here, while the categories are open. */}
      {isSet && (p.unlocked || open) ? <View style={styles.row}><Button testID="parental-lock" label={s.lockAgain} onPress={lockAgain} /></View> : null}
      {msg ? <Para tone={msg.tone} testID="pin-msg">{msg.text}</Para> : null}
    </FocusGroup>
  );
}

// ── groups ────────────────────────────────────────────────────────────────

const PAGE = 20; // focusables registered at once stay bounded on TV
const KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];

/** Categories in the user's order: `prefs.order` first (known rids only), then the rest in provider order. */
export function orderedCategories(cats: readonly Category[], prefs: GroupPrefs): Category[] {
  const byRid = new Map<string, Category>();
  for (const c of cats) byRid.set(c.rid, c);
  const out: Category[] = [];
  const seen = new Set<string>();
  for (const rid of prefs.order || []) { const c = byRid.get(rid); if (c && !seen.has(rid)) { out.push(c); seen.add(rid); } }
  for (const c of cats) if (!seen.has(c.rid)) out.push(c);
  return out;
}

export function GroupsSection(p: { unlocked: boolean }) {
  const { data, locale } = useServices();
  const s = strings[locale];
  const source: SourceId | undefined = data.activeSource();
  const [kind, setKind] = useState<MediaKind>('live');
  const [page, setPage] = useState(0);
  const [renaming, setRenaming] = useState<string | undefined>();
  const [draft, setDraft] = useState('');
  const [prefs, setPrefs] = useState<GroupPrefs>(() => (source ? data.user.groups(source) : { hidden: [], renamed: {}, locked: [] }));
  useEffect(() => { if (source) setPrefs(data.user.groups(source)); }, [data, source]);
  if (!source) return <Para tone="dim">{s.noActiveSource}</Para>;
  const sec = data.section(source, kind);
  const cats = sec ? orderedCategories(sec.categories, prefs) : [];
  const pages = Math.max(1, Math.ceil(cats.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const update = (next: GroupPrefs) => { setPrefs(next); void data.user.setGroups(source, next); };
  const toggleIn = (list: readonly string[], rid: string) => (list.indexOf(rid) >= 0 ? list.filter((x) => x !== rid) : [...list, rid]);
  const move = (i: number, delta: number) => {
    const j = i + delta;
    if (j < 0 || j >= cats.length) return;
    const order = cats.map((c) => c.rid);
    const t = order[i]!; order[i] = order[j]!; order[j] = t;
    update({ ...prefs, order });
  };
  const pinSet = data.user.pin.isSet();
  const kindName = (k: MediaKind) => (k === 'live' ? s.kindLive : k === 'movie' ? s.kindMovie : s.kindSeries);
  return (
    <FocusGroup testID="settings-groups">
      <Choice testID="groups-kind" label={fmt(s.groupsOf, { kind: '' }).trim()} value={kind} options={KINDS} display={(k) => kindName(k as MediaKind)} onChange={(k) => { setKind(k as MediaKind); setPage(0); }} />
      {!pinSet ? <Para tone="dim">{s.pinNeeded}</Para> : null}
      {cats.slice(cur * PAGE, cur * PAGE + PAGE).map((c, k) => {
        const i = cur * PAGE + k;
        const hidden = prefs.hidden.indexOf(c.rid) >= 0, locked = prefs.locked.indexOf(c.rid) >= 0;
        // Until the PIN is entered here, the name of a locked or adult group is not shown, nor put in the rename field.
        const masked = !p.unlocked && (locked || !!c.adult);
        const name = masked ? s.lockedGroup : prefs.renamed[c.rid] || c.name;
        const tags = [hidden ? s.hidden : '', locked ? s.locked : ''].filter(Boolean).join(', ');
        return (
          <View key={c.rid} style={styles.panel} testID={`group-${c.rid}`}>
            <Text style={{ color: colors.text, fontSize: 18 }}>{tags ? `${name} (${tags})` : name}</Text>
            {renaming === c.rid && !masked ? (
              <View>
                <TextField testID={`group-${c.rid}-name`} label={s.rename} value={draft} onChangeText={setDraft} />
                <View style={styles.row}>
                  <Button testID={`group-${c.rid}-name-save`} label={s.save} onPress={() => {
                    const renamed: Record<string, string> = { ...prefs.renamed };
                    const v = draft.trim();
                    if (v && v !== c.name) renamed[c.rid] = v; else delete renamed[c.rid];
                    update({ ...prefs, renamed }); setRenaming(undefined);
                  }} />
                  <Button label={s.cancel} onPress={() => setRenaming(undefined)} />
                </View>
              </View>
            ) : (
              <View style={styles.row}>
                <Button testID={`group-${c.rid}-hide`} label={hidden ? s.show : s.hide} onPress={() => update({ ...prefs, hidden: toggleIn(prefs.hidden, c.rid) })} />
                <Button testID={`group-${c.rid}-lock`} label={locked ? s.unlock : s.lock} disabled={!pinSet || (locked && !p.unlocked)}
                  onPress={() => update({ ...prefs, locked: toggleIn(prefs.locked, c.rid) })} />
                <Button testID={`group-${c.rid}-rename`} label={s.rename} disabled={masked} onPress={() => { setDraft(name); setRenaming(c.rid); }} />
                <Button testID={`group-${c.rid}-up`} label={s.moveUp} disabled={i === 0} onPress={() => move(i, -1)} />
                <Button testID={`group-${c.rid}-down`} label={s.moveDown} disabled={i === cats.length - 1} onPress={() => move(i, 1)} />
              </View>
            )}
          </View>
        );
      })}
      {pages > 1 ? (
        <View style={styles.row}>
          <Button testID="groups-prev" label="‹" disabled={cur === 0} onPress={() => setPage(cur - 1)} />
          <Text style={{ color: colors.dim, fontSize: 16, marginRight: 8 }}>{`${cur + 1} / ${pages}`}</Text>
          <Button testID="groups-next" label="›" disabled={cur >= pages - 1} onPress={() => setPage(cur + 1)} />
        </View>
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
  const [lines] = useState(() => diagnosticsLines(diagnostics.log()));
  const [exported, setExported] = useState(false);
  return (
    <FocusGroup testID="settings-diagnostics">
      <Para tone="dim">{s.diagNote}</Para>
      {Platform.OS === 'web' ? (
        <View style={styles.row}>
          <Button testID="diag-export" label={exported ? s.diagExported : s.diagExport}
            onPress={() => { setExported(downloadText('tuo-iptv-diagnostics.txt', diagnosticsLines(diagnostics.log()).join('\n'))); }} />
        </View>
      ) : null}
      <ScrollView style={{ maxHeight: 520 }} testID="diag-log">
        {lines.length ? <Text style={{ color: colors.text, fontSize: 14, fontFamily: 'monospace' }} selectable>{lines.join('\n')}</Text> : <Para tone="dim">{s.diagEmpty}</Para>}
      </ScrollView>
    </FocusGroup>
  );
}
