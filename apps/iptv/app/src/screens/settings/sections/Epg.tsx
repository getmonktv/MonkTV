// Settings > EPG: guide addresses and time offsets.
import { useRef, useState } from 'react';
import { redactForLog } from '@monktv/source-core';
import { View } from 'react-native';
import type { SourceId } from '../../../contracts';
import { hiddenIn, isBlocked } from '../../../data/access';
import { findByNumber } from '../../../features/live/channels';
import { Button, FocusGroup, Heading, Label, Panel, Para, Row, TextField } from '../../../features/settings/controls';
import { type SettingsStrings, strings } from '../../../features/settings/strings';
import { useSyncStatus } from '../../../hooks/feeds';
import { fmt } from '../../../lib/text';
import { useServices } from '../../../services';
import { useLocal } from '../../../settings/hooks';
import { PREF, settingsBackendOf } from '../../../settings/prefs';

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
