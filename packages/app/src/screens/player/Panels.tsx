// The player's panels for what plays (docs/design.md › Audio, Subtitles and Speed): three chips under a phone's bar
// (three buttons in a wide screen's row), each opening only its own panel: Audio, Subtitles, Speed; the gear opens the
// rest (Playback: the picture, the next episode, skipping). Each control lives in one place. A panel's title says what
// it is and stays while its rows scroll; its list is still while it is open: tracks found later wait behind "3 new ·
// Show". Only what this build's engine can change (`controls`). Also the subtitles' look, which Settings shows too.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useStore } from 'zustand';
import {
  SUBTITLE_BOX,
  SUBTITLE_RGB,
  SUBTITLE_SHADOW,
  secondAllowed,
  type Fit,
  type PlaybackState,
  type SubtitleStyle,
  type Track,
} from '@monktv/player/types';
import type { Key } from '@monktv/platform/types';
import { formatNumber, plural, useLang, useStrings, type Lang } from '../../i18n';
import { controls, playback, subtitleLanguages, usePlayback } from '../../play';
import { videoBox } from '../../shell/video';
import { settings, useSettings } from '../../state';
import {
  FilterChip,
  FocusList,
  Group,
  Icon,
  IconButton,
  Img,
  Line,
  LineLook,
  Pressable,
  ScrollPage,
  Segmented,
  Sheet,
  Text,
  color,
  createListFocus,
  font,
  lineStyles,
  media,
  ringRoom,
  Rule,
  useRowFrame,
  useUi,
  type IconName,
  type Ui,
  SettingSwitch,
} from '../../ui';
import { AUDIO_DELAY, SPEEDS, SUB_POSITION, SUB_SIZE, TEXT_DELAY, canStep, delayText, step, type Steps } from './model';
import { strings } from './strings';
import { strings as settingsStrings } from '../settings/strings';
import {
  audioLabel,
  audioRows,
  mySubtitles,
  newTracks,
  subtitleLabel,
  subtitleRows,
  versionRows,
  type Row,
  type TrackLists,
} from './tracks';

// ── What plays ──

const sameList = (a: readonly Track[], b: readonly Track[]): boolean =>
  a === b ||
  (a.length === b.length &&
    a.every((x, i) => x.id === b[i]!.id && x.label === b[i]!.label && x.language === b[i]!.language));
const sameTracks = (a: TrackLists, b: TrackLists): boolean =>
  sameList(a.audio, b.audio) && sameList(a.text, b.text) && a.audioId === b.audioId && a.textId === b.textId;
const trackState = (s: PlaybackState): TrackLists => ({
  audio: s.audio,
  text: s.text,
  audioId: s.audioId,
  textId: s.textId,
});
/** Speed: files of known length only, where the engine has it (as the gate). */
const speedOf = (s: PlaybackState): number | undefined =>
  controls.speed && !s.live && s.duration > 0 ? s.adjustments.speed : undefined;

/** Which panels there is something for: Audio once a track is known (one too), Subtitles once there is one, Speed. */
export function usePanels(): { audio: boolean; subtitles: boolean; speed: boolean } {
  const bits = usePlayback(
    (s) => (s.audio.length ? 1 : 0) | (s.text.length ? 2 : 0) | (speedOf(s) !== undefined ? 4 : 0),
  );
  return useMemo(() => ({ audio: !!(bits & 1), subtitles: !!(bits & 2), speed: !!(bits & 4) }), [bits]);
}

/** The tracks of `kind` as they were when the panel opened (the selection stays live): what arrives later never moves
 *  a row on screen. `fresh`: how many came since that the panel would show (`shown`: what it shows of a list; all of
 *  it by default); `show()` takes them in. An empty list, or one that lost a track (another stream), takes what there
 *  is at once. */
function useFrozen(
  kind: 'audio' | 'text',
  shown: (list: readonly Track[], s: TrackLists) => readonly Track[] = all,
): { s: TrackLists; fresh: number; show(): void } {
  const live = usePlayback(trackState, sameTracks);
  const [frozen, setFrozen] = useState(() => live[kind]);
  const n = newTracks(frozen, live[kind]);
  if (n < 0) setFrozen(live[kind]);
  const list = n < 0 ? live[kind] : frozen;
  const s = useMemo(() => ({ ...live, [kind]: shown(list, live) }), [live, list, kind, shown]);
  const had = new Set(list.map((t) => t.id));
  const fresh = n > 0 ? shown(live[kind], live).filter((t) => !had.has(t.id)).length : 0;
  return { s, fresh, show: () => setFrozen(live[kind]) };
}

const NO_LANGS: readonly string[] = [];
const all = (list: readonly Track[]): readonly Track[] => list;

/** "1×", "1.5×", "1,25×": as many decimals as the speed has. */
const speedText = (v: number, lang: Lang): string =>
  `${formatNumber(v, lang, Number.isInteger(v) ? 0 : Math.round(v * 100) % 10 ? 2 : 1)}×`;

/** What the audio, subtitles and speed buttons play now ("Italiano 5.1", "English", "1×"), for their labels. */
export function useTrackValues(): { audio?: string; subtitles?: string; speed?: string } {
  const t = useStrings(strings);
  const lang = useLang();
  const s = usePlayback(trackState, sameTracks);
  const speed = usePlayback(speedOf);
  return useMemo(
    () => ({
      audio: audioLabel(s, lang, t),
      // After the button's name: "Subtitles · Off".
      subtitles: !s.text.length ? undefined : s.text.some((x) => x.id === s.textId) ? subtitleLabel(s, lang, t) : t.off,
      speed: speed !== undefined ? speedText(speed, lang) : undefined,
    }),
    [s, speed, lang, t],
  );
}

// ── Phones: the chips under the bar ──

/** Phones (and touch tablets), under the bar: the audio ("Italiano 5.1"), the subtitles ("Inglese", "Off")
 *  and the speed that play, each opening its own panel. */
export const TrackChips = memo(function TrackChips({
  onAudio,
  onSubtitles,
  onSpeed,
}: {
  onAudio(): void;
  onSubtitles(): void;
  onSpeed(): void;
}): ReactElement | null {
  const t = useStrings(strings);
  const lang = useLang();
  const s = usePlayback(trackState, sameTracks);
  const speed = usePlayback(speedOf);
  const chips: { key: string; icon: IconName; text: string; said?: string; onPress(): void }[] = [];
  const audio = audioLabel(s, lang, t);
  if (audio) chips.push({ key: 'player-audio', icon: 'sound', text: audio, onPress: onAudio });
  if (s.text.length)
    chips.push(
      s.text.some((x) => x.id === s.textId)
        ? { key: 'player-subtitles', icon: 'tracks', text: subtitleLabel(s, lang, t), onPress: onSubtitles }
        : { key: 'player-subtitles', icon: 'tracks', text: t.off, said: t.subtitlesOff, onPress: onSubtitles },
    );
  if (speed !== undefined)
    chips.push({ key: 'player-speed', icon: 'speed', text: speedText(speed, lang), onPress: onSpeed });
  if (!chips.length) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
      {chips.map((c, i) => (
        <View key={c.key} style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
          {i ? (
            <View style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: media.line2, marginHorizontal: 8 }} />
          ) : null}
          <Pressable
            onPress={c.onPress}
            accessibilityRole="button"
            accessibilityLabel={c.said ?? c.text}
            testID={c.key}
            focusable={false}
            style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, flexShrink: 1 }}
          >
            <Icon name={c.icon} size={15} color={media.ash} />
            <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginLeft: 5, flexShrink: 1 }}>
              {c.text}
            </Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
});

// ── The panels' parts ──

/** A heading in a panel's list (`first`: at its top, no room above), at the bottom of its fixed `height`. */
const heading = (u: Ui, text: string, first: boolean, height: number): ReactNode => (
  <Text
    variant="heading"
    tone="ash"
    numberOfLines={1}
    style={{ height, paddingTop: first ? 0 : u.size(14, 32), marginBottom: 0 }}
  >
    {text}
  </Text>
);

/** A hairline between a panel's tracks and its settings. */
function Divider(): ReactElement {
  const u = useUi();
  return (
    <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: color.line2, marginVertical: u.size(10, 20) }} />
  );
}

/** Heights of a panel's rows (a Line with its note, spacing included: half above it, half under it, each as much as the
 *  focus ring takes, as a cell clips it) and of a heading above one. */
const rowSizes = (u: Ui) => ({
  row: u.size(64, 112),
  gap: 2 * u.size(4, 8),
  head: u.size(44, 80),
});

/** A panel's rows: a name and a note, a count and a chevron for a language of several versions, a check on what plays.
 *  Only the rows in view are mounted (FocusList). The focus starts on `start` (a row's key), else on what plays.
 *  `footer`: the panel's settings after the rows; `fresh`: tracks found since it opened, shown by the pill under it. */
function TrackList({
  prefix,
  rows,
  start,
  onPick,
  footer,
  fresh,
  onFresh,
}: {
  prefix: string;
  rows: readonly Row[];
  start?: string | undefined;
  onPick(r: Row): void;
  footer?: ReactNode;
  fresh: number;
  onFresh(): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const lang = useLang();
  const sz = rowSizes(u);
  const room = ringRoom(u);
  const focus = useMemo(() => createListFocus(prefix), [prefix]);
  const first = useRef(-1);
  if (first.current < 0) {
    const at = start === undefined ? -1 : rows.findIndex((r) => r.key === start);
    first.current = Math.max(0, at >= 0 ? at : rows.findIndex((r) => r.selected));
  }
  useEffect(() => focus.want(first.current), [focus]);
  // Taken in: the focus goes back to what plays (the pill it was on is gone).
  const merged = useRef(false);
  useEffect(() => {
    if (!merged.current) return;
    merged.current = false;
    focus.want(
      Math.max(
        0,
        rows.findIndex((r) => r.selected),
      ),
    );
  }, [rows, focus]);
  const heightOf = useCallback((r: Row) => sz.row + (r.head ? sz.head : 0), [sz.row, sz.head]);
  const renderAbove = useCallback(
    (r: Row, pos: number) => (r.head ? heading(u, r.head, pos === 0, sz.head) : null),
    [u, sz.head],
  );
  const renderCell = useCallback(
    ({ item, focused }: { item: Row; focused: boolean }) => (
      <LineLook
        label={item.title}
        {...(item.note ? { note: item.note } : {})}
        {...(item.count > 1 ? { value: String(item.count), chevron: true } : {})}
        selected={item.selected}
        focused={focused}
        height={sz.row - sz.gap}
      />
    ),
    [sz.row, sz.gap],
  );
  // A phone's panel is as tall as its rows and settings, up to most of the screen.
  const [footH, setFootH] = useState(0);
  const content = rows.reduce((h, r) => h + heightOf(r), 0) + footH + 2 * room;
  return (
    <>
      <View
        style={[
          u.stacked ? { height: Math.min(content, Math.round(u.height * 0.7)), flexShrink: 1 } : { flex: 1 },
          // Into the sheet's padding by the ring's room, which the list keeps around its rows: they line up with the
          // title, and the focus ring is not clipped.
          { margin: -room },
        ]}
      >
        <FocusList
          items={rows}
          itemHeight={heightOf}
          focus={focus}
          renderAbove={renderAbove}
          renderCell={renderCell}
          onPress={onPick}
          initialIndex={first.current}
          inset={room}
          radius={u.radius.panel}
          testID={`${prefix}-list`}
          footer={
            footer ? <View onLayout={(e) => setFootH(Math.round(e.nativeEvent.layout.height))}>{footer}</View> : null
          }
        />
      </View>
      {fresh > 0 ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: room + u.size(8, 16) }}>
          <FilterChip
            id="player-fresh"
            icon="plus"
            label={plural(fresh, lang, t.fresh)}
            onPress={() => {
              merged.current = true;
              onFresh();
            }}
          />
        </View>
      ) : null}
    </>
  );
}

/** A setting changed by steps: its name, −, its value, +. */
function Stepper({
  id,
  label,
  value,
  steps,
  text,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  steps: Steps;
  text: string;
  onChange(v: number): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const st = lineStyles(u);
  const size = u.button;
  const frame = useRowFrame();
  return (
    <View style={[st.line, frame.band]} testID={id}>
      {frame.rule ? <Rule inset={st.line.paddingHorizontal} /> : null}
      <View style={st.lineText}>
        <Text variant="body" numberOfLines={1} style={font('500')}>
          {label}
        </Text>
      </View>
      <IconButton
        icon="minus"
        label={t.less.replace('{name}', label)}
        size={size}
        dim={!canStep(value, -1, steps)}
        focusKey={`${id}-less`}
        testID={`${id}-less`}
        onPress={() => onChange(step(value, -1, steps))}
      />
      <Text
        variant="body"
        numberOfLines={1}
        testID={`${id}-value`}
        style={{ width: u.size(76, 140), textAlign: 'center' }}
      >
        {text}
      </Text>
      <IconButton
        icon="plus"
        label={t.more.replace('{name}', label)}
        size={size}
        dim={!canStep(value, 1, steps)}
        focusKey={`${id}-more`}
        testID={`${id}-more`}
        onPress={() => onChange(step(value, 1, steps))}
      />
    </View>
  );
}

/** A setting with a few choices: its name and a Segmented. */
function Choice<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: Record<T, string>;
  onChange(v: T): void;
}): ReactElement {
  const u = useUi();
  const st = lineStyles(u);
  const frame = useRowFrame();
  // A phone puts the choices under the name, as wide as the line: three words do not fit beside it.
  return (
    <View
      style={[st.line, frame.band, u.stacked ? { flexDirection: 'column', alignItems: 'stretch' } : null]}
      testID={id}
    >
      {frame.rule ? <Rule inset={st.line.paddingHorizontal} /> : null}
      {/* Beside it (TV), the name keeps its width and the choices give way. */}
      <View style={u.stacked ? { marginBottom: 8 } : [st.lineText, { flexShrink: 0, flexBasis: 'auto' }]}>
        <Text variant="body" numberOfLines={1} style={font('500')}>
          {label}
        </Text>
      </View>
      <View style={u.stacked ? null : { width: u.px(420), flexShrink: 1 }}>
        <Segmented
          focusKey={id}
          value={value}
          onChange={onChange}
          options={(Object.keys(options) as T[]).map((k) => ({ id: k, label: options[k], testID: `${id}-${k}` }))}
        />
      </View>
    </View>
  );
}

const pct = (n: number): string => `${n}%`;

/** A line of subtitles as `look` draws it, over `art` (else the player's dark ground). */
function SubtitleSample({ look, art }: { look: SubtitleStyle; art?: string | undefined }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const [w, setW] = useState(0);
  const h = u.size(120, 240);
  const box = look.background === 'box';
  return (
    <View
      onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}
      style={{
        height: h,
        marginBottom: u.size(8, 12),
        borderRadius: u.radius.panel,
        overflow: 'hidden',
        backgroundColor: media.stone,
        borderWidth: 1,
        borderColor: color.hairline,
        alignItems: 'center',
        justifyContent: 'flex-end',
      }}
      testID="subtitle-sample"
    >
      {art && w ? (
        <View style={StyleSheet.absoluteFill}>
          <Img uri={art} width={w} height={h} />
        </View>
      ) : null}
      <Text
        variant="body"
        numberOfLines={2}
        style={{
          fontSize: Math.round((u.size(16, 32) * look.size) / 100),
          lineHeight: Math.round((u.size(22, 44) * look.size) / 100),
          color: SUBTITLE_RGB[look.color],
          textAlign: 'center',
          marginHorizontal: u.size(12, 24),
          marginBottom: Math.round(h * (0.08 + look.position / 100)),
          ...(box
            ? { backgroundColor: SUBTITLE_BOX, paddingHorizontal: u.size(6, 10) }
            : look.background === 'shadow'
              ? SUBTITLE_SHADOW
              : {}),
        }}
      >
        {t.sample}
      </Text>
    </View>
  );
}

/** The subtitles' look (a setting: every video, from the next cue): a sample line over `art`, then size, colour,
 *  background and position. The Subtitles panel's Appearance page and Settings › Audio and subtitles. `id`: the
 *  controls' key prefix. */
export function SubtitleLook({ id, art, onUse }: { id: string; art?: string | undefined; onUse?(): void }) {
  const t = useStrings(strings);
  const look = useSettings((s) => s.subtitleStyle);
  const to = (patch: Partial<SubtitleStyle>): void => {
    settings.update({ subtitleStyle: { ...settings.getState().subtitleStyle, ...patch } });
    onUse?.();
  };
  return (
    <View testID={`${id}-style`}>
      <SubtitleSample look={look} art={art} />
      <Group>
        <Stepper
          id={`${id}-size`}
          label={t.size}
          value={look.size}
          steps={SUB_SIZE}
          text={pct(look.size)}
          onChange={(v) => to({ size: v })}
        />
        <Choice
          id={`${id}-color`}
          label={t.color}
          value={look.color}
          options={t.colors}
          onChange={(v) => to({ color: v })}
        />
        <Choice
          id={`${id}-background`}
          label={t.background}
          value={look.background}
          options={t.backgrounds}
          onChange={(v) => to({ background: v })}
        />
        <Stepper
          id={`${id}-position`}
          label={t.position}
          value={look.position}
          steps={SUB_POSITION}
          text={look.position ? `+${pct(look.position)}` : pct(0)}
          onChange={(v) => to({ position: v })}
        />
      </Group>
    </View>
  );
}

// ── The panels ──

interface PanelProps {
  onClose(): void;
  /** A setting changed: the HUD stays a while more. */
  onUse(): void;
  /** Keys that go on to the player under it (CH± over a channel). */
  pass: readonly Key[];
}

/** The first row's focus key of a list that starts on what plays. */
const startKey = (prefix: string, rows: readonly Row[]): string =>
  `${prefix}-${Math.max(
    0,
    rows.findIndex((r) => r.selected),
  )}`;

/** Audio: every track in the stream's order, the one playing checked; then its delay. */
export function AudioSheet({ onClose, onUse, pass }: PanelProps): ReactElement {
  const t = useStrings(strings);
  const lang = useLang();
  const { s, fresh, show } = useFrozen('audio');
  const rows = useMemo(() => audioRows(s, lang, t), [s, lang, t]);
  const delay = usePlayback((x) => x.adjustments.audioDelay);
  const canDelay = usePlayback((x) => (x.controls ?? controls).audioDelay); // Apple: mpv has it, AVPlayer not
  const initial = useRef(startKey('player-audio-track', rows)).current;
  const footer = canDelay ? (
    <>
      <Divider />
      <Stepper
        id="player-audio-delay"
        label={t.delay}
        value={delay}
        steps={AUDIO_DELAY}
        text={delayText(delay, lang)}
        onChange={(v) => {
          playback.adjust({ audioDelay: v });
          onUse();
        }}
      />
    </>
  ) : null;
  return (
    <Sheet
      overVideo
      title={t.audio}
      icon="sound"
      focusKey="player-audio-sheet"
      initialFocus={initial}
      onClose={onClose}
      pass={pass}
      testID="player-audio-sheet"
    >
      <TrackList
        prefix="player-audio-track"
        rows={rows}
        onPick={(r) => {
          if (r.id !== null) playback.selectAudio(r.id);
          onClose();
        }}
        footer={footer}
        fresh={fresh}
        onFresh={show}
      />
    </Sheet>
  );
}

/** The page that picks the second subtitle line. */
const SECOND = '\u0000second';

/** Subtitles: Off, then each language once; a language of several versions opens its page ("‹ English": the file's,
 *  then each add-on's); then the look (a page) and the delay. Back from a page goes back to the languages. */
export function SubtitlesSheet({ onClose, onUse, pass }: PanelProps): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const lang = useLang();
  const st = useStrings(settingsStrings);
  const textLanguages = useSettings((x) => x.textLanguages);
  const audioLanguages = useSettings((x) => x.audioLanguages);
  const filter = useSettings((x) => x.subtitleFilter);
  // Only my languages: the profile's subtitle languages, its first and second.
  const mine = textLanguages === 'off' ? NO_LANGS : textLanguages;
  const shown = useCallback(
    (list: readonly Track[], x: TrackLists) => (filter ? mySubtitles(list, mine, x.textId) : list),
    [filter, mine],
  );
  const { s, fresh, show } = useFrozen('text', shown);
  const langs = useMemo(() => subtitleLanguages({ textLanguages, audioLanguages }), [textLanguages, audioLanguages]);
  /** A language's page, or the look's. `second`: the pages pick the second line (Controls.secondText). */
  const [page, setPage] = useState<{ key: string; title: string } | 'look' | undefined>();
  const [second, setSecond] = useState(false);
  const text2Id = usePlayback((x) => x.text2Id ?? null);
  const can = usePlayback((x) => x.controls ?? controls);
  const first = s.text.find((x) => x.id === s.textId);
  /** The second line's choices: the tracks the engine can show beside the first. */
  const s2 = useMemo(
    () => ({ ...s, text: s.text.filter((x) => secondAllowed(can, first, x)), textId: text2Id }),
    [s, can, first, text2Id],
  );
  const lists = second ? s2 : s;
  /** The row the languages' list goes back to. */
  const [from, setFrom] = useState<string | undefined>();
  const versions = page && page !== 'look' && page.key !== SECOND ? page.key : undefined;
  const rows = useMemo(
    () => (versions === undefined ? subtitleRows(lists, langs, lang, t) : versionRows(lists, versions, lang, t)),
    [lists, langs, lang, t, versions],
  );
  const delay = usePlayback((x) => x.adjustments.textDelay);
  const canDelay = usePlayback((x) => (x.controls ?? controls).textDelay); // Vega: not for the video's own captions
  const initial = useRef(startKey('player-sub-lang', rows)).current;
  const up = (): void => {
    // A language's page of the second line goes back to the second line's list; that list to the first's.
    if (second && page !== undefined && typeof page !== 'string' && page.key !== SECOND)
      return setPage({ key: SECOND, title: t.secondLine });
    setSecond(false);
    setPage(undefined);
  };
  const pick = (r: Row): void => {
    if (r.count > 1) {
      setFrom(r.key);
      setPage({ key: r.key, title: r.title });
      return;
    }
    if (second) playback.selectText2(r.id);
    else playback.selectText(r.id);
    onClose();
  };
  const both = !!can.secondText && !!first;
  // Appearance is always there; the filter switch only where the profile has subtitle languages.
  const footer = (
    <>
      <Divider />
      {both ? (
        <Line
          label={t.secondLine}
          value={s2.text.some((x) => x.id === text2Id) ? subtitleLabel(s2, lang, t) : st.secondNone}
          chevron
          focusKey="player-sub-second"
          testID="player-sub-second"
          onPress={() => {
            setFrom(undefined);
            setSecond(true);
            setPage({ key: SECOND, title: t.secondLine });
          }}
        />
      ) : null}
      {mine.length ? <SettingSwitch name="subtitleFilter" label={st.subtitleFilter} id="player-sub-filter" /> : null}
      <Line
        label={t.look}
        chevron
        focusKey="player-sub-look"
        testID="player-sub-look"
        onPress={() => {
          setFrom(undefined);
          setPage('look');
        }}
      />
      {canDelay ? (
        <Stepper
          id="player-text-delay"
          label={t.delay}
          value={delay}
          steps={TEXT_DELAY}
          text={delayText(delay, lang)}
          onChange={(v) => {
            playback.adjust({ textDelay: v });
            onUse();
          }}
        />
      ) : null}
    </>
  );
  return (
    <Sheet
      overVideo
      title={page === 'look' ? t.look : page ? page.title : t.subtitles}
      icon="tracks"
      focusKey="player-subtitles-sheet"
      initialFocus={initial}
      onClose={onClose}
      {...(page ? { onBack: up } : {})}
      pass={pass}
      testID="player-subtitles-sheet"
    >
      {page === 'look' ? (
        <View style={u.stacked ? { height: Math.round(u.height * 0.7), flexShrink: 1 } : { flex: 1 }}>
          <ScrollPage fit>
            <SubtitleLook id="player-sub" onUse={onUse} />
          </ScrollPage>
        </View>
      ) : (
        <TrackList
          key={`${second ? '2' : ''}${versions ?? ''}`}
          prefix={versions === undefined ? 'player-sub-lang' : 'player-sub-version'}
          rows={rows}
          start={versions === undefined ? from : undefined}
          onPick={pick}
          footer={versions === undefined && !second ? footer : null}
          fresh={fresh}
          onFresh={show}
        />
      )}
    </Sheet>
  );
}

/** Speed: one row of the speeds a file of known length plays at. */
export function SpeedSheet({ onClose, onUse, pass }: PanelProps): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const lang = useLang();
  const speed = usePlayback((s) => s.adjustments.speed);
  return (
    <Sheet
      overVideo
      title={t.speed}
      icon="speed"
      focusKey="player-speed-sheet"
      initialFocus={`player-speed-set-${speed}`}
      onClose={onClose}
      pass={pass}
      testID="player-speed-sheet"
    >
      <View style={{ paddingBottom: u.size(8, 16) }}>
        <Segmented
          focusKey="player-speed-set"
          value={String(speed)}
          onChange={(v) => {
            playback.adjust({ speed: Number(v) });
            onUse();
          }}
          options={SPEEDS.map((v) => ({ id: String(v), label: speedText(v, lang), testID: `player-speed-${v}` }))}
        />
      </View>
    </Sheet>
  );
}

/** The gear's panel, the rest: the picture (until the app restarts), and the settings of Settings › Playback that
 *  change what plays: the next episode for an episode, skipping for a film or an episode. */
export function PlaybackSheet({
  onClose,
  onUse,
  pass,
  title,
  episode,
}: PanelProps & { title: boolean; episode: boolean }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const st = useStrings(settingsStrings);
  const fit = useStore(videoBox, (s) => s.fit);
  return (
    <Sheet
      overVideo
      title={t.playback}
      icon="settings"
      focusKey="player-playback-sheet"
      initialFocus="player-fit"
      onClose={onClose}
      pass={pass}
      testID="player-playback-sheet"
    >
      <View style={u.stacked ? { flexShrink: 1 } : { flex: 1 }}>
        <ScrollPage fit>
          <Choice<Fit>
            id="player-fit"
            label={t.picture}
            value={fit}
            options={t.fits}
            onChange={(v) => {
              videoBox.setState({ fit: v });
              onUse();
            }}
          />
          {episode ? <SettingSwitch name="autoplayNext" label={st.autoplay} id="player-autoplay" /> : null}
          {title ? <SettingSwitch name="autoSkip" label={st.autoSkip} id="player-auto-skip" /> : null}
        </ScrollPage>
      </View>
    </Sheet>
  );
}
