// Player screen (DESIGN §5.3 Player row, §5.11, §5.12, §5.14; look: design A): full-screen HUD over the persistent player
// layer (owned by the PlaybackController; this screen only switches its layout), auto-hide, zap keys, Left = channel list,
// Right = last channels, Guide = mini-guide, audio/subtitle pickers from PlaybackState.tracks, catch-up "watch from start"
// for archive channels, typed error messages. Back closes an overlay, else marks `returning` so the screen it returns to
// emits nav:back-focused, and pops through nav.
// Params: idx (section index of the channel, from Live), preview (1 = return to the preview pane instead of stopping),
// serverSkewMs (server − device clock, ms, from the account check), season and ep (numbers of the episode, for its title).
// VOD and catch-up (movies, episodes, timeshift): OK / Play-Pause pause and resume, Left/Right and RW/FF seek, the HUD
// shows position and duration; the live-only overlays (channel list, last channels, mini-guide, zap) stay live-only.
// The remote reaches the HUD's buttons only on purpose, so the keys above keep their meaning: OK on the visible HUD (live)
// or Down on it (VOD, where OK pauses) enters the row, Left/Right move, OK presses, Up and Back leave it; CH± and the
// hidden HUD leave it too. On the error screen Left/Right move between its buttons (focus starts on Retry) and past the
// ends keep their meaning. The screen owns this focus, so no arrow depends on the layout. Mouse and touch press any button.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ADDONS, type PlaybackController, type PlaybackState, type PlayerError, type ScreenProps, type SourceId } from '../../contracts';
import { isBlocked, useHidden } from '../../data/access';
import { nowNextAt, type Programme } from '../../data/epg-window';
import { itemKeyOf } from '../../data/item-key';
import { useServices } from '../../services';
import { LiveChip, LogoPlate } from '../../ui/live';
import { useUi, type Ui } from '../../ui/theme';
import { fmtTime } from '../live/format';
import { useScreenKeys, type KeyInfo } from '../live/keys';
import { indexOfRow, notePlayed, readChannel, resolveRow, useLiveSession } from '../live/session';
import { setClockSkew, useNowSec } from '../live/ticker';
import { useLeave } from '../start-play';
import { clockOf, fmt } from '../text';
import { Bar, Chip, Pill, RoundButton, SeekBar, type RoundAction } from './controls';
import { ChannelSheet, MiniGuide, TrackSheet, type SheetKeys } from './Sheets';
import { neighbour, useHeldOk, usePlayback, usePosition, type Action } from './state';
import { playerStrings, type PlayerStrings } from './strings';
import { plateSize, styles } from './styles';
import { Pressable } from '../../ui/Pressable';

export const HUD_HIDE_MS = 5000;
/** How long a seek's jump stays on screen; seeks closer than this add up. */
const SEEK_NOTE_MS = 1200;
/** After a drag the bar stays at its target until the film is this near to it, or for this long when it never gets there. */
const SEEK_NEAR_S = 3;
const SEEK_WAIT_MS = 15_000;

type Overlay = 'none' | 'channels' | 'recent' | 'guide' | 'audio' | 'text';

export const SEEK_SHORT_S = 10;
export const SEEK_LONG_S = 30;

/** Typed error message: one text per player-core ErrorCategory, plus the stable code. A full account (the panel's
 *  active_cons) and a refused stream (458/509/403/429 after the retry) get their own text, whatever the HTTP category. */
export function errorMessage(e: PlayerError, t: PlayerStrings): string {
  const p = (e.params ?? {}) as { reason?: unknown; active?: unknown; max?: unknown };
  if (p.reason === 'account-full') {
    return typeof p.max === 'number' ? fmt(t.accountFull, { active: String(p.active ?? p.max), max: String(p.max) }) : t['err_rate-limit'];
  }
  if (p.reason === 'other-tab') return t.otherTab;
  if (p.reason === 'stream-limit') return t.streamLimit;
  const k = `err_${e.category}` as keyof PlayerStrings;
  return t[k] ?? t.err_unknown;
}

/** The picture's height class, once its track is known (one track, or the one the user chose). */
function qualityOf({ status, tracks, selection }: Pick<PlaybackState, 'status' | 'tracks' | 'selection'>): string | undefined {
  if (status === 'loading' || status === 'idle') return undefined;
  const v = tracks.video.length === 1 ? tracks.video[0] : tracks.video.find((x) => x.id === selection.video);
  const w = v?.width ?? 0, h = v?.height ?? 0;
  if (!w && !h) return undefined;
  return w >= 3800 || h >= 2100 ? '4K' : w >= 1900 || h >= 1080 ? 'FHD' : w >= 1280 || h >= 720 ? 'HD' : 'SD';
}

export function Screen({ params, nav }: ScreenProps) {
  const services = useServices();
  const { data, playback, keys, target } = services;
  const t = playerStrings(services.locale);
  const u = useUi(target.deviceClass);
  const look = styles(u);
  const st = usePlayback(playback);
  const host = useRef<View>(null);
  // There is no ref once the stream closes (also for hide, until show): Player keeps the row's item, so its source,
  // keys and Back stay the same.
  const item = st.ref ?? st.row?.ref;
  const source: SourceId | undefined = item?.source ?? data.activeSource();
  const section = source ? data.section(source, 'live') : undefined;
  // The channels of the overlays and the neighbours to prefetch: never a row behind the parental PIN.
  const { blocked } = useHidden(data, source, section);
  const playedList = useLiveSession((x) => x.list), played = useLiveSession((x) => x.recent);
  const zapRows = useMemo(() => (blocked ? playedList.filter((i) => !blocked[i]) : playedList), [playedList, blocked]);
  const recent = useMemo(() => (blocked ? played.filter((i) => !blocked[i]) : played), [played, blocked]);

  useEffect(() => {
    playback.layout('full');
    const skew = Number(params?.serverSkewMs);
    if (Number.isFinite(skew)) setClockSkew(skew);
  }, [playback, params]);

  // current section index: from params on entry, then from rows this session resolved (zaps)
  const paramIdx = typeof params?.idx === 'number' ? params.idx : params?.idx !== undefined ? Number(params.idx) : undefined;
  const idx = st.row ? indexOfRow(st.row) : paramIdx;
  // prefetch the zap neighbours of the session list (2 row calls), so the index of the next channel is known after a zap
  const [, rowKnown] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!source || idx === undefined) return;
    const p = zapRows.indexOf(idx);
    if (p < 0) return;
    for (const q of [p - 1, p + 1]) {
      const i = zapRows[q];
      // The rows known so far are not reactive: a zap may have reached this one while it was read.
      if (i !== undefined) void resolveRow(data, source, i).then(() => { if (indexOfRow(playback.state().row) === i) rowKnown(); }, () => {});
    }
  }, [data, playback, source, idx, zapRows]);

  // ── HUD auto-hide ──
  const [hud, setHud] = useState(true);
  /** The button of the row with remote focus; undefined outside the row. */
  const [rowFocus, setRowFocus] = useState<string | undefined>(undefined);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hideHud = useCallback(() => { setHud(false); setRowFocus(undefined); }, []);
  const showHud = useCallback(() => {
    setHud(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(hideHud, HUD_HIDE_MS);
  }, [hideHud]);
  useEffect(() => { showHud(); return () => { if (hideTimer.current) clearTimeout(hideTimer.current); }; }, [showHud]);
  const rowKey = st.row ? `${st.row.ref.source}|${String(st.row.ref.rid)}` : '';
  useEffect(() => { setRowFocus(undefined); if (rowKey) showHud(); }, [rowKey, showHud]);

  // ── now/next of the current channel; for a recording, the programme it starts with ──
  const from = st.catchup?.start;
  const [nn, setNn] = useState<{ idx: number; from: number | undefined; now?: Programme; next?: Programme } | undefined>(undefined);
  const nowSec = useNowSec();
  useEffect(() => {
    if (!source || idx === undefined) return undefined;
    let live = true;
    (from === undefined ? data.epg.nowNext(source, [idx]) : data.epg.window(source, [idx], from, from + 1)).then((w) => {
      if (live) setNn({ idx, from, ...nowNextAt(w, 0) });
    }, () => { if (live) setNn({ idx, from }); });
    return () => { live = false; };
  }, [data, source, idx, from, nowSec >= (nn?.now?.stop ?? Infinity)]); // refetch when the current programme ends
  const known = nn && nn.idx === idx && nn.from === from ? nn : undefined;

  // ── overlays ──
  const [overlay, setOverlay] = useState<Overlay>('none');
  const sheetKeys: SheetKeys = useRef(null);
  const open = useCallback((o: Overlay) => { setOverlay(o); showHud(); }, [showHud]);
  const closeSheet = useCallback(() => setOverlay('none'), []);
  // A clicked button keeps the browser's focus, and with it OK: the screen takes both back when a sheet opens or closes.
  useEffect(() => { host.current?.focus(); }, [overlay]);

  // Every play from Player is shown full screen: a close (a revoked lease) has hidden the layer.
  const leave = useLeave();
  const zap = useCallback((d: 1 | -1) => { setRowFocus(undefined); playback.zap(d); }, [playback]);
  const playIndex = useCallback((i: number) => {
    if (!source || isBlocked(data, source, 'live', i)) return;
    const read = readChannel(data, source, section, i, () => {
      notePlayed(source, i);
      setOverlay('none');
      setRowFocus(undefined);
      playback.layout('full');
    });
    // Leaving cancels a pick that is still read, never the stream (Back to the preview pane keeps it): no signal.
    void playback.play((current) => read(() => current() && !leave.aborted));
  }, [data, source, section, playback, leave]);

  const now = from === undefined && known?.now && known.now.stop > nowSec ? known.now : undefined;
  // A channel hidden by a relock goes on playing, but nothing new starts from it.
  const archive = !!st.row?.archiveDays && !(blocked && idx !== undefined && blocked[idx]);
  const watchFromStart = useCallback(() => {
    if (!st.row || !now) return false;
    setOverlay('none');
    playback.layout('full');
    void playback.play({ ref: st.row.ref, row: st.row, catchup: { start: now.start, durationSec: now.stop - now.start } });
    return true;
  }, [st.row, now, playback]);

  const goBack = useCallback(() => {
    useLiveSession.setState({ returning: true });
    // Back to the preview pane (the controller keeps its last box), else nothing plays and the layer is hidden again.
    if (item?.kind === 'live' && !st.catchup && (params?.preview === 1 || params?.preview === '1')) playback.layout('preview');
    else { playback.layout('hidden'); void playback.stop(); }
    nav.back();
  }, [params, playback, nav, item, st.catchup]);

  const vod = !!item && (item.kind !== 'live' || !!st.catchup);
  const togglePause = useCallback(() => { playback.togglePause(); showHud(); }, [playback, showHud]);
  /** The jump of the seeks just made, shown for a moment. */
  const [jump, setJump] = useState(0);
  useEffect(() => {
    if (!jump) return undefined;
    const timer = setTimeout(() => setJump(0), SEEK_NOTE_MS);
    return () => clearTimeout(timer);
  }, [jump]);
  const seek = useCallback((d: number) => { playback.seekBy(d); setJump((j) => (j * d > 0 ? j + d : d)); showHud(); }, [playback, showHud]);

  // ── favourite ──
  // While a zap waits for its row, the row shown has the new name but still the old channel's ref.
  // An add-on stream is no library item: nothing could open the favourite.
  const favKey = st.row && st.row.ref.source !== ADDONS && (idx === undefined || !section || st.row.ref.kind !== 'live' || section.name(idx) === st.row.name) ? itemKeyOf(st.row.ref) : undefined;
  const favorite = useSyncExternalStore(
    useCallback((cb: () => void) => data.user.on(cb), [data]),
    () => !!favKey && data.user.isFavorite(favKey),
  );

  // ── connections: the panel's last answer, never asked for here ──
  const account = useSyncExternalStore(useCallback((cb: () => void) => data.sync.on(cb), [data]), () => (source ? data.account(source) : undefined));
  const inUse = account?.info.activeConnections, allowed = account?.info.maxConnections;
  const connections = account && typeof inUse === 'number' && typeof allowed === 'number'
    ? fmt(t.connections, { active: inUse, max: allowed, time: fmtTime(Math.floor(account.checkedAt / 1000)) }) : undefined;

  // ── error screen ──
  const failed = st.status === 'error' && st.error ? st.error : undefined;
  const retry = (o?: { force?: boolean }): void => { void playback.retry(o); };
  // "Play anyway" (account full) needs a second, explicit step: the warning that it may disconnect another viewer.
  const [confirmForce, setConfirmForce] = useState(false);
  /** The button of the error screen the arrows moved to, else its first one. The HUD's timer leaves it alone. */
  const [answer, setAnswer] = useState<string | undefined>(undefined);
  const askForce = (on: boolean): void => { setConfirmForce(on); setAnswer(undefined); };
  useEffect(() => { setConfirmForce(false); setAnswer(undefined); setRowFocus(undefined); }, [st.error]);
  const answers: Action[] = !failed ? [] : confirmForce ? [
    { id: 'player-play-anyway-cancel', label: t.cancel, press: () => askForce(false) },
    { id: 'player-play-anyway-confirm', label: t.playAnywayConfirm, press: () => { askForce(false); retry({ force: true }); } },
  ] : [
    { id: 'player-retry', label: t.retry, press: () => retry() },
    ...((failed.params as { reason?: unknown } | undefined)?.reason === 'account-full'
      ? [{ id: 'player-play-anyway', label: t.playAnyway, press: () => askForce(true) }] : []),
  ];

  // ── the HUD's buttons: only what works for this item ──
  const buttons: RoundAction[] = [];
  const add = (on: unknown, b: RoundAction): void => { if (on) buttons.push(b); };
  const still = st.status === 'paused' || st.status === 'ended';
  add(vod, { id: 'player-playpause', icon: still ? 'play' : 'pause', label: still ? t.play : t.pause, press: togglePause });
  add(vod, { id: 'player-rw', icon: 'rw', label: fmt(t.rw, { n: SEEK_SHORT_S }), press: () => seek(-SEEK_SHORT_S) });
  add(vod, { id: 'player-ff', icon: 'ff', label: fmt(t.ff, { n: SEEK_SHORT_S }), press: () => seek(SEEK_SHORT_S) });
  add(!vod && section && zapRows.length, { id: 'player-btn-channels', icon: 'channels', label: t.channels, press: () => open('channels') });
  add(!vod && section && idx !== undefined, { id: 'player-btn-guide', icon: 'guide', label: t.miniGuide, press: () => open('guide') });
  add(!vod && archive && now, { id: 'player-catchup', icon: 'start', label: t.watchFromStart, hint: t.keyRed, press: watchFromStart });
  add(!vod && section && recent.length, { id: 'player-btn-recent', icon: 'recent', label: t.recent, press: () => open('recent') });
  add(st.tracks.audio.length > 1, { id: 'player-btn-audio', icon: 'audio', label: t.audio, hint: t.keyYellow, press: () => open('audio') });
  add(st.tracks.text.length, { id: 'player-btn-text', icon: 'text', label: t.subtitles, hint: t.keyBlue, press: () => open('text') });
  add(favKey, {
    id: 'player-btn-favorite', icon: 'favorite', filled: favorite, label: favorite ? t.unfavorite : t.favorite,
    press: () => { if (favKey) void data.user.setFavorite(favKey, !favorite).catch(() => undefined); showHud(); },
  });

  // The buttons the remote is on: the error screen's, or the row's once it was entered. None while a sheet has the keys.
  const inRow = !failed && hud && buttons.some((b) => b.id === rowFocus);
  const active: readonly Action[] = overlay !== 'none' ? [] : failed ? answers : inRow ? buttons : [];
  const focused = active.find((b) => b.id === (failed ? answer : rowFocus)) ?? active[0];
  const enterRow = (): void => { showHud(); setRowFocus(buttons[0]?.id); };

  const heldOk = useHeldOk(host, keys);
  const onKey = (k: KeyInfo): boolean => {
    if (k.action === 'ok' && heldOk(k)) { showHud(); return true; }   // a held OK counts once
    if (k.action === 'stop') { goBack(); return true; }
    if (focused) {
      const step = k.action === 'left' ? -1 : k.action === 'right' ? 1 : 0;
      const to = step ? neighbour(active, focused.id, step) : undefined;
      if (to) { if (failed) setAnswer(to.id); else setRowFocus(to.id); showHud(); return true; }
      // Error screen: OK = Retry until the arrows moved (a fresh attempt; the account check runs again on a cold tune).
      if (k.action === 'ok') { showHud(); focused.press(); return true; }
      // The ends of the row and of the warning hold the focus; past the error buttons Left and Right open the lists.
      if (step && (inRow || confirmForce)) { showHud(); return true; }
      if (confirmForce && k.action === 'back') { askForce(false); return true; }
      if (inRow && (k.action === 'up' || k.action === 'back')) { setRowFocus(undefined); showHud(); return true; }
      if (inRow && k.action === 'down') { showHud(); return true; }
    }
    if (vod && overlay === 'none') {
      switch (k.action) {
        case 'ok': case 'playPause': togglePause(); return true;
        case 'play': if (still) togglePause(); else showHud(); return true;
        case 'pause': if (st.status === 'playing' || st.status === 'buffering') togglePause(); else showHud(); return true;
        case 'left': seek(-SEEK_SHORT_S); return true;
        case 'right': seek(SEEK_SHORT_S); return true;
        case 'rw': seek(-SEEK_LONG_S); return true;
        case 'ff': seek(SEEK_LONG_S); return true;
        case 'down': if (hud && !failed) enterRow(); else showHud(); return true;
        case 'up': case 'info': showHud(); return true;
        case 'yellow': open('audio'); return true;
        case 'blue': open('text'); return true;
        case 'back': goBack(); return true;
        default: if (k.action) showHud(); return false;
      }
    }
    if (overlay !== 'none') {
      if (k.action === 'back') { closeSheet(); return true; }
      if (k.action === 'chUp') { zap(1); return true; }
      if (k.action === 'chDown') { zap(-1); return true; }
      showHud();
      if (k.action === 'left' || k.action === 'right') return true;
      if (k.action !== 'up' && k.action !== 'down' && k.action !== 'ok') return false;
      sheetKeys.current?.(k.action);
      return true;
    }
    switch (k.action) {
      case 'up': case 'chUp': zap(1); showHud(); return true;
      case 'down': case 'chDown': zap(-1); showHud(); return true;
      case 'left': open('channels'); return true;
      case 'right': open('recent'); return true;
      case 'guide': open('guide'); return true;
      case 'info': if (hud) hideHud(); else showHud(); return true;
      case 'ok': if (hud) enterRow(); else showHud(); return true;
      case 'yellow': open('audio'); return true;
      case 'blue': open('text'); return true;
      case 'red': return archive ? watchFromStart() : false;
      case 'back': goBack(); return true;
      case 'playPause': case 'play': case 'pause': showHud(); return true;
      default:
        if (k.action) showHud();
        return false;
    }
  };
  useScreenKeys(host, keys, onKey);

  const row = st.row;
  const live = item?.kind === 'live';
  const quality = qualityOf(st);
  const days = live ? row?.archiveDays : undefined;
  const episode = Number(params?.season) > 0 && Number(params?.ep) > 0 ? ` · S${Number(params!.season)} · E${Number(params!.ep)}` : '';
  const logo = row?.logo ?? (favKey && live && idx !== undefined ? section?.icon(idx) : undefined);
  const chrome = hud || overlay !== 'none';
  const status = st.status === 'loading' ? t.loading : st.status === 'buffering' ? t.buffering : '';
  const middle = (
    <View style={look.middle} pointerEvents="none">
      {failed ? null : jump
        ? <Text testID="player-seek" style={look.status}>{`${jump < 0 ? '−' : '+'}${Math.abs(jump)} s`}</Text>
        : status ? <Text style={look.status}>{status}</Text> : null}
    </View>
  );
  const sheet = { u, t, onClose: closeSheet };
  return (
    <View ref={host} testID="screen-player" style={look.root} tabIndex={-1}>
      {failed ? (
        <View testID="player-error" style={look.error}>
          <View style={look.errorBody}>
            <ScrollView contentContainerStyle={look.errorPage}>
              <Text style={look.errorTitle}>{t.errorTitle}</Text>
              <Text style={look.errorText}>{errorMessage(failed, t)}</Text>
              <Text style={look.code}>{failed.code}</Text>
              {confirmForce ? <View testID="player-play-anyway-warning"><Text style={[look.errorText, look.warning]}>{t.playAnywayWarning}</Text></View> : null}
              <View style={look.actions}>
                {answers.map((a) => <Pill key={a.id} u={u} action={a} focused={a === focused} />)}
              </View>
            </ScrollView>
          </View>
        </View>
      ) : null}
      {chrome || failed ? (
        <View testID="player-hud" style={[look.hud, failed ? null : look.hudShade]} pointerEvents={failed ? 'box-none' : 'auto'}>
          {/* A tap on the picture closes the sheet, else hides the HUD. Never over the error buttons. */}
          {failed ? null : <Pressable testID="player-tap" style={StyleSheet.absoluteFill} onPress={overlay !== 'none' ? closeSheet : hideHud} accessibilityLabel={t.close} />}
          <View style={look.top} pointerEvents="box-none">
            {u.tv ? null : <View style={look.back}><RoundButton u={u} bare action={{ id: 'player-back', icon: 'back', label: t.back, press: goBack }} /></View>}
            {live && row ? <View style={look.plate}><LogoPlate u={u} src={logo} name={row.name} {...plateSize(u)} /></View> : null}
            <View style={look.names} pointerEvents="none">
              <Text style={look.name} numberOfLines={1}>{`${row?.num ? `${row.num} · ` : ''}${row?.name ?? ''}${episode}`}</Text>
              {quality || days ? (
                <View style={look.chips}>
                  {quality ? <Chip u={u} label={quality} /> : null}
                  {days ? <Chip u={u} label={days === 1 ? t.catchupDay : fmt(t.catchupDays, { n: days })} /> : null}
                </View>
              ) : null}
              {connections ? <Text testID="player-connections" style={look.dim} numberOfLines={1}>{connections}</Text> : null}
            </View>
            <Text testID="player-clock" style={look.clock}>{fmtTime(nowSec)}</Text>
          </View>
          {middle}
          {failed ? null : (
            <View style={look.bottom} pointerEvents="box-none">
              {vod ? (
                <>
                  {st.catchup ? (
                    <View testID="player-programme">
                      <View style={look.line}>
                        <Chip u={u} label={t.catchup} />
                        <Text style={look.state}>{`${fmtTime(st.catchup.start)}–${fmtTime(st.catchup.start + st.catchup.durationSec)}`}</Text>
                      </View>
                      {known?.now ? <Text style={look.title} numberOfLines={1}>{known.now.title}</Text> : null}
                    </View>
                  ) : null}
                  <Position key={st.key} u={u} t={t} playback={playback} paused={st.status === 'paused'} onUse={showHud} />
                </>
              ) : <LiveNow u={u} t={t} live={st.live} nowSec={nowSec} now={now} next={known?.next} none={!!known} />}
              <View style={look.row} pointerEvents="box-none">
                {buttons.map((b) => <RoundButton key={b.id} u={u} action={b} focused={b === focused} />)}
              </View>
            </View>
          )}
        </View>
      ) : (
        <>
          {/* Nothing covers the video: the text of the wait shows only while there is no picture yet. */}
          {st.status === 'loading' ? <View style={look.hud} pointerEvents="none">{middle}</View> : null}
          <Pressable testID="player-tap" style={StyleSheet.absoluteFill} onPress={showHud} accessibilityLabel={t.showControls} />
        </>
      )}
      {overlay === 'channels' && section && !vod ? <ChannelSheet {...sheet} keys={sheetKeys} side="left" s={section} title={t.channels} list={zapRows} current={idx} onPick={playIndex} testID="player-channels" /> : null}
      {overlay === 'recent' && section && !vod ? <ChannelSheet {...sheet} keys={sheetKeys} side="right" s={section} title={t.recent} list={recent} current={idx} onPick={playIndex} testID="player-recent" /> : null}
      {overlay === 'guide' && section && source && !vod ? <MiniGuide {...sheet} s={section} source={source} idx={idx} list={zapRows} /> : null}
      {overlay === 'audio' || overlay === 'text' ? <TrackSheet key={overlay} {...sheet} keys={sheetKeys} kind={overlay} st={st} playback={playback} /> : null}
    </View>
  );
}

/** A live channel: its programme with start, end and what is left, and the next one. `none`: the EPG answered. */
function LiveNow({ u, t, live, nowSec, now, next, none }: {
  u: Ui; t: PlayerStrings; live: boolean; nowSec: number; now: Programme | undefined; next: Programme | undefined; none: boolean;
}): ReactElement {
  const look = styles(u);
  return (
    <View testID="player-programme" pointerEvents="none">
      <View style={look.line}>{live ? <LiveChip u={u} label={t.live} /> : null}</View>
      <Text testID="player-title" style={look.title} numberOfLines={1}>{now ? now.title : none ? t.noInfo : ''}</Text>
      {now ? (
        <View style={look.line}>
          <Text testID="player-start" style={[look.time, look.timeLeft]}>{fmtTime(now.start)}</Text>
          <Bar u={u} value={(nowSec - now.start) / Math.max(1, now.stop - now.start)} />
          <Text testID="player-end" style={[look.time, look.timeRight]}>{fmtTime(now.stop)}</Text>
        </View>
      ) : null}
      {now || next ? (
        <View style={look.ends}>
          <Text testID="player-left" style={look.dim} numberOfLines={1}>{now ? fmt(t.minutesLeft, { n: Math.max(1, Math.ceil((now.stop - nowSec) / 60)) }) : ''}</Text>
          {next ? <Text testID="player-next" style={[look.dim, look.next]} numberOfLines={1}>{`${t.next} · ${fmtTime(next.start)} ${next.title}`}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/** A film, an episode or a recording: the only part that follows the time. */
function Position({ u, t, playback, paused, onUse }: { u: Ui; t: PlayerStrings; playback: PlaybackController; paused: boolean; onUse(): void }): ReactElement {
  const look = styles(u);
  const { at: played, duration } = usePosition(playback);
  const ends = Number.isFinite(duration) && duration > 0;
  /** Where the finger is; once let go, where the film is going until it gets there. */
  const [target, setTarget] = useState<{ to: number; released?: boolean } | undefined>(undefined);
  const arrived = !!target?.released && Math.abs(played - target.to) <= SEEK_NEAR_S;
  useEffect(() => {
    if (!target?.released) return undefined;
    if (arrived) { setTarget(undefined); return undefined; }
    const timer = setTimeout(() => setTarget(undefined), SEEK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [target, arrived]);
  const at = target ? target.to : played;
  const drag = (v: number | undefined): void => { onUse(); setTarget(v === undefined ? undefined : { to: Math.floor(v * duration) }); };
  const seek = (v: number): void => {
    const to = Math.floor(v * duration);
    onUse();
    setTarget({ to, released: true });
    playback.seekBy(to - playback.state().currentTime);
  };
  return (
    <View testID="player-position" pointerEvents="box-none">
      <View style={look.line}>
        {ends ? <SeekBar u={u} value={at / duration} label={clockOf(at)} onDrag={drag} onSeek={seek} /> : <Bar u={u} value={0} />}
      </View>
      <View style={look.ends} pointerEvents="none">
        <Text style={look.time}>{`${paused ? `${t.paused}  ` : ''}${clockOf(at)} / ${Number.isFinite(duration) ? clockOf(duration) : '--:--'}`}</Text>
        {ends ? <Text style={[look.dim, look.next]}>{fmt(t.minutesLeft, { n: Math.ceil(Math.max(0, duration - at) / 60) })}</Text> : null}
      </View>
    </View>
  );
}
