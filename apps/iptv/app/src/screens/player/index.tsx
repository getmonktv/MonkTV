// Player screen (DESIGN §5.3 Player row, §5.11, §5.12, §5.14): full-screen HUD over the persistent player layer (owned by
// the PlaybackController; this screen only switches its layout), auto-hide, zap keys, Left = channel list, Right = last
// channels, Guide = mini-guide, audio/subtitle pickers from PlaybackState.tracks, catch-up "watch from start" for archive
// channels, typed error messages. Back closes an overlay, else marks `returning` so the screen it returns to emits
// nav:back-focused, and pops through nav.
// Params: idx (section index of the channel, from Live), preview (1 = return to the preview pane instead of stopping),
// serverSkewMs (server − device clock, ms, from the account check).
// VOD and catch-up (movies, episodes, timeshift): OK / Play-Pause pause and resume, Left/Right and RW/FF seek, the HUD
// shows position and duration; the live-only overlays (channel list, last channels, mini-guide, zap) stay live-only.
// Pointer users get on-screen Back and Play/Pause controls in the HUD.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LegendList } from '@legendapp/list/react-native';
import type { PlaybackController, PlaybackState, PlayerError, ScreenProps, SectionView, SourceId } from '../../contracts';
import { useServices } from '../../services';
import { setFocus, useFocusable } from '../../focus';
import { fmtTime } from '../live/format';
import { useScreenKeys, type KeyInfo } from '../live/keys';
import { indexOfRow, notePlayed, resolveRow, useLiveSession } from '../live/session';
import { setClockSkew, useNowSec } from '../live/ticker';
import { C, styles as live } from '../live/styles';
import { playerStrings, type PlayerStrings } from './strings';

export const HUD_HIDE_MS = 5000;
const OPTION_H = 48;

type Overlay = 'none' | 'channels' | 'recent' | 'guide' | 'audio' | 'text';

/** Optional controls on the controller (not in the §5.18 contract; feature-detected). */
interface TrackSelectable { selectAudio?(id: string): void; selectText?(id: string | null): void }
interface Transport { togglePause?(): void; seekBy?(seconds: number): void }
/** Error-screen actions (PlaybackController.retry; feature-detected). */
interface Retryable { retry?(o?: { force?: boolean }): Promise<void> }
export const SEEK_SHORT_S = 10;
export const SEEK_LONG_S = 30;

/** "1:02:03" / "4:05". */
export function clockOf(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec % 60), m = Math.floor(sec / 60) % 60, h = Math.floor(sec / 3600);
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

interface Programme { start: number; stop: number; title: string }

/** Typed error message: one text per player-core ErrorCategory, plus the stable code. A full account (the panel's
 *  active_cons) and a refused stream (458/509/403/429 after the retry) get their own text, whatever the HTTP category. */
export function errorMessage(e: PlayerError, t: PlayerStrings): string {
  const p = (e.params ?? {}) as { reason?: unknown; active?: unknown; max?: unknown };
  if (p.reason === 'account-full') {
    return typeof p.max === 'number' ? t.accountFull.replace('{active}', String(p.active ?? p.max)).replace('{max}', String(p.max)) : t['err_rate-limit'];
  }
  if (p.reason === 'stream-limit') return t.streamLimit;
  const k = `err_${e.category}` as keyof PlayerStrings;
  return t[k] ?? t.err_unknown;
}

function usePlayback(p: PlaybackController): PlaybackState {
  return useSyncExternalStore(p.on.bind(p), p.state.bind(p), p.state.bind(p));
}

export function Screen({ params, nav }: ScreenProps) {
  const { data, playback, keys, locale } = useServices();
  const t = playerStrings(locale);
  const st = usePlayback(playback);
  const host = useRef<View>(null);
  // There is no ref once the stream closes (also for hide, until show): Player keeps the row's item, so its source,
  // keys and Back stay the same.
  const item = st.ref ?? st.row?.ref;
  const source: SourceId | undefined = item?.source ?? data.activeSource();
  const section = source ? data.section(source, 'live') : undefined;

  useEffect(() => {
    playback.layout('full');
    const skew = Number(params?.serverSkewMs);
    if (Number.isFinite(skew)) setClockSkew(skew);
  }, [playback, params]);

  // current section index: from params on entry, then from rows this session resolved (zaps)
  const paramIdx = typeof params?.idx === 'number' ? params.idx : params?.idx !== undefined ? Number(params.idx) : undefined;
  const idx = st.row ? indexOfRow(st.row) : paramIdx;
  // prefetch the zap neighbours of the session list (2 row calls), so the index of the next channel is known after a zap
  useEffect(() => {
    if (!source || idx === undefined) return;
    const list = useLiveSession.getState().list;
    const p = list.indexOf(idx);
    if (p < 0) return;
    for (const q of [p - 1, p + 1]) { const i = list[q]; if (i !== undefined) void resolveRow(data, source, i).catch(() => {}); }
  }, [data, source, idx]);

  // ── HUD auto-hide ──
  const [hud, setHud] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showHud = useCallback(() => {
    setHud(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setHud(false), HUD_HIDE_MS);
  }, []);
  useEffect(() => { showHud(); return () => { if (hideTimer.current) clearTimeout(hideTimer.current); }; }, [showHud]);
  const rowKey = st.row ? `${st.row.ref.source}|${String(st.row.ref.rid)}` : '';
  useEffect(() => { if (rowKey) showHud(); }, [rowKey, showHud]);

  // ── now/next of the current channel ──
  const [nn, setNn] = useState<{ idx: number; now?: Programme; next?: Programme } | undefined>(undefined);
  const nowSec = useNowSec();
  useEffect(() => {
    if (!source || idx === undefined) return undefined;
    let live = true;
    data.epg.nowNext(source, [idx]).then((w) => {
      if (!live) return;
      const a = w.offsets[0] ?? 0, b = w.offsets[1] ?? 0;
      const p = (j: number): Programme => ({ start: w.start[j]!, stop: w.stop[j]!, title: w.title[j] ?? '' });
      setNn({ idx, ...(b > a ? { now: p(a) } : {}), ...(b - a > 1 ? { next: p(a + 1) } : {}) });
    }, () => { if (live) setNn({ idx }); });
    return () => { live = false; };
  }, [data, source, idx, nowSec >= (nn?.now?.stop ?? Infinity)]); // refetch when the current programme ends

  // ── overlays ──
  const [overlay, setOverlay] = useState<Overlay>('none');
  const open = useCallback((o: Overlay) => { setOverlay(o); showHud(); }, [showHud]);

  /** The newest pick whose row is still read: Stop, Back, CH±, Retry, Play anyway and Watch from start cancel it.
   *  Leaving Player itself never stops the stream (Back to the preview pane keeps it). */
  const pick = useRef<object | undefined>(undefined);
  useEffect(() => () => { pick.current = undefined; }, []);
  /** Every play from Player is shown full screen: a close (a revoked lease) has hidden the layer. */
  const play = useCallback((req: Parameters<PlaybackController['play']>[0]) => { playback.layout('full'); return playback.play(req); }, [playback]);
  const zap = useCallback((d: 1 | -1) => { pick.current = undefined; playback.zap(d); }, [playback]);
  const playIndex = useCallback(async (i: number) => {
    if (!source) return;
    const mine = pick.current = {};
    const row = await resolveRow(data, source, i);
    if (pick.current !== mine) return;
    notePlayed(source, i);
    setOverlay('none');
    await play({ ref: row.ref, row, idx: i });
  }, [data, source, play]);

  const now = nn && nn.idx === idx && nn.now && nn.now.stop > nowSec ? nn.now : undefined;
  const archive = !!st.row?.archiveDays;
  const watchFromStart = useCallback(() => {
    if (!st.row || !now) return false;
    pick.current = undefined;
    void play({ ref: st.row.ref, row: st.row, catchup: { start: now.start, durationSec: now.stop - now.start } });
    return true;
  }, [st.row, now, play]);

  const goBack = useCallback(() => {
    pick.current = undefined;
    useLiveSession.setState({ returning: true });
    // Back to the preview pane (the controller keeps its last box), else nothing plays and the layer is hidden again.
    if (item?.kind === 'live' && !st.catchup && (params?.preview === 1 || params?.preview === '1')) playback.layout('preview');
    else { playback.layout('hidden'); void playback.stop(); }
    nav.back();
  }, [params, playback, nav, item, st.catchup]);

  const transport = playback as PlaybackController & Transport;
  const vod = !!item && (item.kind !== 'live' || !!st.catchup);
  const togglePause = useCallback(() => { transport.togglePause?.(); showHud(); }, [transport, showHud]);
  const seek = useCallback((d: number) => { transport.seekBy?.(d); showHud(); }, [transport, showHud]);

  const retryable = playback as PlaybackController & Retryable;
  const retry = (o?: { force?: boolean }): void => { pick.current = undefined; void retryable.retry!(o); };
  // "Play anyway" (account full) needs a second, explicit step: the warning that it may disconnect another viewer.
  const [confirmForce, setConfirmForce] = useState(false);
  useEffect(() => { setConfirmForce(false); }, [st.error]);
  const onKey = useCallback((k: KeyInfo): boolean => {
    if (k.action === 'stop') { goBack(); return true; }
    // Error screen: OK = Retry (a fresh attempt; the account check runs again on a cold tune).
    if (st.status === 'error' && overlay === 'none' && retryable.retry && k.action === 'ok') { retry(); return true; }
    if (vod && overlay === 'none') {
      switch (k.action) {
        case 'ok': case 'playPause': togglePause(); return true;
        case 'play': if (st.status === 'paused') togglePause(); else showHud(); return true;
        case 'pause': if (st.status === 'playing' || st.status === 'buffering') togglePause(); else showHud(); return true;
        case 'left': seek(-SEEK_SHORT_S); return true;
        case 'right': seek(SEEK_SHORT_S); return true;
        case 'rw': seek(-SEEK_LONG_S); return true;
        case 'ff': seek(SEEK_LONG_S); return true;
        case 'up': case 'down': case 'info': showHud(); return true;
        case 'yellow': open('audio'); return true;
        case 'blue': open('text'); return true;
        case 'back': goBack(); return true;
        default: if (k.action) showHud(); return false;
      }
    }
    if (overlay !== 'none') {
      if (k.action === 'back') { setOverlay('none'); return true; }
      if (k.action === 'chUp') { zap(1); return true; }
      if (k.action === 'chDown') { zap(-1); return true; }
      showHud();
      return false;                                     // norigin moves inside the overlay
    }
    switch (k.action) {
      case 'up': case 'chUp': zap(1); showHud(); return true;
      case 'down': case 'chDown': zap(-1); showHud(); return true;
      case 'left': open('channels'); return true;
      case 'right': open('recent'); return true;
      case 'guide': open('guide'); return true;
      case 'info': case 'ok': if (hud && k.action === 'info') { setHud(false); } else showHud(); return true;
      case 'yellow': open('audio'); return true;
      case 'blue': open('text'); return true;
      case 'red': return archive ? watchFromStart() : false;
      case 'back': goBack(); return true;
      case 'playPause': case 'play': case 'pause': showHud(); return true;
      default:
        if (k.action) showHud();
        return false;
    }
  }, [overlay, zap, showHud, open, hud, archive, watchFromStart, goBack, vod, togglePause, seek, st.status, retryable]);
  useScreenKeys(host, keys, onKey);

  const row = st.row;
  const num = row?.num;
  return (
    <View ref={host} testID="screen-player" style={styles.root}>
      {st.status === 'error' && st.error ? (
        <View testID="player-error" style={styles.error}>
          <Text style={live.dialogTitle}>{t.errorTitle}</Text>
          <Text style={live.sub}>{errorMessage(st.error, t)}</Text>
          <Text style={styles.code}>{st.error.code}</Text>
          {retryable.retry && confirmForce ? (
            <View testID="player-play-anyway-warning">
              <Text style={live.sub}>{t.playAnywayWarning}</Text>
              <View style={styles.controls}>
                <Control testID="player-play-anyway-confirm" label={t.playAnywayConfirm} onPress={() => { setConfirmForce(false); retry({ force: true }); }} />
                <Control testID="player-play-anyway-cancel" label={t.cancel} onPress={() => setConfirmForce(false)} />
              </View>
            </View>
          ) : retryable.retry ? (
            <View style={styles.controls}>
              <Control testID="player-retry" label={t.retry} onPress={() => retry()} />
              {(st.error.params as { reason?: unknown } | undefined)?.reason === 'account-full' ? (
                <Control testID="player-play-anyway" label={t.playAnyway} onPress={() => setConfirmForce(true)} />
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
      {hud || overlay !== 'none' ? (
        <View testID="player-hud" style={styles.hud}>
          <View style={styles.hudTop}>
            <Text style={styles.hudName} numberOfLines={1}>{num ? `${num}  ` : ''}{row?.name ?? ''}</Text>
            <Text testID="player-clock" style={styles.clock}>{fmtTime(nowSec)}</Text>
          </View>
          <Text style={live.sub} numberOfLines={1}>
            {st.catchup ? `${fmtTime(st.catchup.start)} ` : st.live ? `${t.live}  ` : ''}
            {now ? `${fmtTime(now.start)}–${fmtTime(now.stop)}  ${now.title}` : nn && nn.idx === idx ? t.noInfo : ''}
          </Text>
          {vod ? (
            <View testID="player-position">
              <Text style={live.sub}>{`${st.status === 'paused' ? `${t.paused}  ` : ''}${clockOf(st.currentTime)} / ${Number.isFinite(st.duration) ? clockOf(st.duration) : '--:--'}`}</Text>
              <View style={live.bar}><View style={[live.barFill, { width: `${Number.isFinite(st.duration) && st.duration > 0 ? Math.round(Math.min(1, st.currentTime / st.duration) * 100) : 0}%` }]} /></View>
            </View>
          ) : now ? <View style={live.bar}><View style={[live.barFill, { width: `${Math.round(Math.min(1, (nowSec - now.start) / Math.max(1, now.stop - now.start)) * 100)}%` }]} /></View> : null}
          {!vod && nn?.next && nn.idx === idx ? <Text style={live.sub} numberOfLines={1}>{`${t.next}: ${fmtTime(nn.next.start)}  ${nn.next.title}`}</Text> : null}
          {st.status === 'loading' || st.status === 'buffering' ? <Text testID={st.waiting ? 'player-waiting' : undefined} style={live.sub}>{st.status === 'loading' ? (st.waiting === 'previous-stream' ? t.freeingPrevious : t.loading) : t.buffering}</Text> : null}
          {archive && now && !st.catchup ? <Text testID="player-catchup" style={live.sub}>{`● ${t.watchFromStart}`}</Text> : null}
          <Text style={live.sub}>{vod ? t.hintVod : t.hint}</Text>
          <View style={styles.controls}>
            <Control testID="player-back" label={t.back} onPress={goBack} />
            {vod ? <Control testID="player-playpause" label={st.status === 'paused' ? t.play : t.pause} onPress={togglePause} /> : null}
            {vod ? <Control testID="player-rw" label={`−${SEEK_SHORT_S}s`} onPress={() => seek(-SEEK_SHORT_S)} /> : null}
            {vod ? <Control testID="player-ff" label={`+${SEEK_SHORT_S}s`} onPress={() => seek(SEEK_SHORT_S)} /> : null}
          </View>
        </View>
      ) : st.status === 'error' && st.error ? null /* the full-screen tap layer would cover Retry / Play anyway */
        : <Pressable testID="player-tap" style={StyleSheet.absoluteFill} onPress={showHud} accessibilityLabel={t.showControls} />}
      {overlay === 'channels' && section && !vod ? <ChannelOverlay s={section} title={t.channels} list={useLiveSession.getState().list} current={idx} onPick={playIndex} testID="player-channels" /> : null}
      {overlay === 'recent' && section && !vod ? <ChannelOverlay s={section} title={t.recent} list={useLiveSession.getState().recent} current={idx} onPick={playIndex} testID="player-recent" /> : null}
      {overlay === 'guide' && section && source && !vod ? <MiniGuide s={section} source={source} idx={idx} t={t} /> : null}
      {overlay === 'audio' || overlay === 'text' ? <TrackPicker kind={overlay} st={st} playback={playback} t={t} onDone={() => setOverlay('none')} /> : null}
    </View>
  );
}

function ChannelOverlay({ s, title, list, current, onPick, testID }: {
  s: SectionView; title: string; list: readonly number[]; current: number | undefined; onPick: (i: number) => void; testID: string;
}) {
  const data = useMemo(() => (list.length ? Array.from(list) : []), [list]);
  const start = Math.max(0, current === undefined ? 0 : data.indexOf(current));
  useEffect(() => { requestFocus(`player-opt-${start}`); }, [start]);
  return (
    <View testID={testID} style={styles.side}>
      <Text style={live.dialogTitle}>{title}</Text>
      <LegendList
        data={data}
        keyExtractor={(_, i) => String(i)}
        getFixedItemSize={() => OPTION_H}
        estimatedItemSize={OPTION_H}
        initialScrollIndex={start}
        recycleItems={false}
        renderItem={({ item, index }) => <Option k={index} label={`${s.num?.[item] || ''} ${s.name(item)}`.trim()} active={item === current} onPick={() => onPick(item)} />}
      />
    </View>
  );
}

function MiniGuide({ s, source, idx, t }: { s: SectionView; source: SourceId; idx: number | undefined; t: PlayerStrings }) {
  const { data } = useServices();
  const list = useLiveSession.getState().list;
  const rows = useMemo(() => {
    const p = idx === undefined ? -1 : list.indexOf(idx);
    if (p < 0) return idx === undefined ? [] : [idx];
    return list.slice(Math.max(0, p - 2), p + 3);
  }, [list, idx]);
  const [w, setW] = useState<Awaited<ReturnType<typeof data.epg.nowNext>> | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (rows.length) data.epg.nowNext(source, rows).then((x) => { if (alive) setW(x); }, () => {});
    return () => { alive = false; };
  }, [data, source, rows]);
  return (
    <View testID="player-guide" style={styles.bottom}>
      <Text style={live.dialogTitle}>{t.miniGuide}</Text>
      {rows.map((i, k) => {
        const a = w?.offsets[k] ?? 0, b = w?.offsets[k + 1] ?? 0;
        const line = !w ? '' : b > a ? `${fmtTime(w.start[a]!)} ${w.title[a] ?? ''}${b - a > 1 ? `  ·  ${fmtTime(w.start[a + 1]!)} ${w.title[a + 1] ?? ''}` : ''}` : t.noInfo;
        return (
          <View key={i} style={[styles.guideRow, i === idx && styles.guideCurrent]}>
            <Text style={live.optionText} numberOfLines={1}>{s.name(i)}</Text>
            <Text style={live.sub} numberOfLines={1}>{line}</Text>
          </View>
        );
      })}
    </View>
  );
}

function TrackPicker({ kind, st, playback, t, onDone }: { kind: 'audio' | 'text'; st: PlaybackState; playback: PlaybackController; t: PlayerStrings; onDone: () => void }) {
  const sel = playback as PlaybackController & TrackSelectable;
  const tracks = kind === 'audio' ? st.tracks.audio : st.tracks.text;
  const current = kind === 'audio' ? st.selection.audio : st.selection.text;
  const options: { id: string | null; label: string }[] = [
    ...(kind === 'text' ? [{ id: null, label: t.off }] : []),
    ...tracks.map((x, k) => ({ id: x.id, label: x.label || x.language || `${t.track} ${k + 1}` })),
  ];
  useEffect(() => { requestFocus('player-opt-0'); }, []);
  const pick = (id: string | null) => {
    if (kind === 'audio' && id !== null) sel.selectAudio?.(id);
    if (kind === 'text') sel.selectText?.(id);
    onDone();
  };
  return (
    <View testID={`player-${kind}`} style={styles.side}>
      <Text style={live.dialogTitle}>{kind === 'audio' ? t.audio : t.subtitles}</Text>
      {options.length === 0 ? <Text style={live.sub}>{t.noTracks}</Text> : null}
      {options.map((o, k) => <Option key={o.id ?? 'off'} k={k} label={o.label} active={o.id === current} onPick={() => pick(o.id)} />)}
    </View>
  );
}

/** On-screen control for mouse/touch (Back, Play/Pause, seek); also focusable for the remote. */
function Control({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }) {
  const { ref, focused } = useFocusable({ focusKey: testID, onEnterPress: onPress });
  return (
    <Pressable ref={ref} testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.control, focused && live.rowFocused]}>
      <Text style={live.optionText}>{label}</Text>
    </Pressable>
  );
}

function Option({ k, label, active, onPick }: { k: number; label: string; active: boolean; onPick: () => void }) {
  const { ref, focused } = useFocusable({ focusKey: `player-opt-${k}`, onEnterPress: onPick });
  return (
    <Pressable ref={ref} testID={`player-opt-${k}`} onPress={onPick} style={[live.option, focused && live.rowFocused]}>
      <Text style={[live.optionText, active && { color: C.accent }]} numberOfLines={1}>{active ? `✓ ${label}` : label}</Text>
    </Pressable>
  );
}

function requestFocus(key: string) {
  setTimeout(() => { void setFocus(key); }, 0);
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  hud: { position: 'absolute', left: 48, right: 48, bottom: 40, padding: 20, backgroundColor: 'rgba(11,13,18,0.85)', borderRadius: 8 },
  hudTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hudName: { color: C.text, fontSize: 26, flex: 1 },
  clock: { color: C.text, fontSize: 22, marginLeft: 16 },
  error: { position: 'absolute', left: 0, right: 0, top: 120, alignItems: 'center', padding: 24 },
  code: { color: C.dim, fontSize: 12, marginTop: 8 },
  side: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 420, padding: 16, backgroundColor: 'rgba(18,21,28,0.95)' },
  bottom: { position: 'absolute', left: 48, right: 48, bottom: 40, padding: 16, backgroundColor: 'rgba(18,21,28,0.95)', borderRadius: 8 },
  guideRow: { paddingVertical: 6, paddingHorizontal: 8 },
  controls: { flexDirection: 'row', marginTop: 12 },
  control: { paddingVertical: 8, paddingHorizontal: 16, marginRight: 8, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.08)' },
  guideCurrent: { backgroundColor: C.focus },
});

