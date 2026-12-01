// The right column of Live: the channel the remote is on (logo, number, name, quality, catch-up days), its programme and
// the next ones, the keys; above them the preview box, only in "OK previews first" or while a preview plays. Focus changes
// text only; what needs a read waits until it rests. Both reads (the row and the stored guide) are local: this pane never
// opens a stream and never asks the provider.
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactElement, type RefObject } from 'react';
import { Text, View, type LayoutChangeEvent } from 'react-native';
import { RowFlag, type PlaybackController, type PlaybackState, type SectionView, type SourceId } from '../../contracts';
import { programmesAt, type Programme } from '../../data/epg-window';
import { useServices } from '../../services';
import { LiveChip, LogoPlate, Progress } from '../../ui/live';
import type { Ui } from '../../ui/theme';
import { channelNumber, type ListData, type NumberingMode } from '../../features/live/channels';
import { fmtTime } from '../../lib/time';
import { look, minutesLeft, progressOf, qualityOf, sizes } from './look';
import { resolveRow } from '../../features/live/session';
import type { LiveStore } from './store';
import type { LiveStrings } from '../../features/live/strings';
import { useNowSec } from '../../lib/now';

/** Focus rests this long before the pane reads the row and the stored guide. */
export const INFO_REST_MS = 300;
const COMING_SEC = 12 * 3600;
const COMING_MAX = 8;

/** One primitive of the playback state (it changes several times a second). */
function usePlaybackValue<T extends string | boolean | undefined>(playback: PlaybackController, pick: (st: PlaybackState) => T): T {
  return useSyncExternalStore(useCallback((cb: () => void) => playback.on(() => cb()), [playback]), () => pick(playback.state()));
}

interface Details { s: SectionView; i: number; archiveDays?: number; programmes: readonly Programme[] }

export interface InfoPaneProps {
  u: Ui; source: SourceId; s: SectionView; list: ListData; mode: NumberingMode; groupNums?: Uint32Array; store: LiveStore; t: LiveStrings;
  /** "OK previews first". */
  previews: boolean;
  box: RefObject<View | null>; onBoxLayout(e: LayoutChangeEvent): void;
}

export function InfoPane({ u, source, s, list, mode, groupNums, store, t, previews, box, onBoxLayout }: InfoPaneProps): ReactElement | null {
  const { data, playback } = useServices();
  const st = look(u);
  const showing = usePlaybackValue(playback, (p) => p.layout === 'preview');
  const pos = store((x) => x.focused);
  const i = list[pos];
  const boxShown = previews || showing;
  const [details, setDetails] = useState<Details | undefined>(undefined);
  useEffect(() => {
    if (i === undefined || s.flags[i]! & RowFlag.separator) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      const from = Math.floor(Date.now() / 1000);
      const guide = s.flags[i]! & RowFlag.noEpg ? Promise.resolve([]) : data.epg.window(source, [i], from, from + COMING_SEC).then((w) => programmesAt(w, 0), () => []);
      Promise.all([resolveRow(data, source, i), guide]).then(([row, programmes]) => {
        if (alive && data.section(source, 'live') === s) setDetails({ s, i, programmes, ...(row.archiveDays ? { archiveDays: row.archiveDays } : {}) });
      }, () => undefined);
    }, INFO_REST_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [data, source, s, i]);

  if (u.stacked && !boxShown) return null;
  const known = details && details.s === s && details.i === i ? details : undefined;
  const channel = i !== undefined && !(s.flags[i]! & RowFlag.separator) ? i : undefined;
  return (
    <View testID="live-preview" style={st.info}>
      {boxShown ? (
        <View ref={box} testID="live-preview-video" style={st.video} accessibilityLabel={t.preview} onLayout={onBoxLayout}>
          <PreviewBox u={u} playback={playback} showing={showing} s={s} i={channel} t={t} />
        </View>
      ) : null}
      {u.stacked || channel === undefined ? null : (
        <View style={st.infoFill}>
          <Identity u={u} s={s} i={channel} num={channelNumber(mode, s, list, pos, groupNums)} days={known?.archiveDays} store={store} t={t} />
          <Programmes u={u} i={channel} stored={known?.programmes} store={store} t={t} />
          <View style={st.hints}>
            <Hint u={u} k="OK" label={previews ? t.preview : t.hintPlay} />
            <Hint u={u} k="0" label={t.lastChannel} />
            {u.tv ? <Hint u={u} k={t.guideKey} label={t.hintGuide} /> : null}
          </View>
        </View>
      )}
    </View>
  );
}

/** What is in the box. Over the video (the layer below it): nothing but small labels. */
function PreviewBox({ u, playback, showing, s, i, t }: { u: Ui; playback: PlaybackController; showing: boolean; s: SectionView; i: number | undefined; t: LiveStrings }): ReactElement {
  const st = look(u);
  const status = usePlaybackValue(playback, (p) => p.status);
  const name = usePlaybackValue(playback, (p) => p.row?.name);
  if (!showing) {
    const { width, height } = sizes(u).bigLogo;
    return (
      <View style={[st.videoNote, st.videoIdle]}>
        {i === undefined ? null : <LogoPlate u={u} src={undefined} name={s.name(i)} width={width} height={height} />}
        <Text style={st.videoText}>{t.hintPreview}</Text>
      </View>
    );
  }
  const note = status === 'error' ? t.previewFailed : status === 'playing' || status === 'paused' ? undefined : t.loading;
  return (
    <>
      {note ? <View style={st.videoNote}><Text style={st.videoText}>{note}</Text></View> : null}
      <View style={st.videoTop}>
        {status === 'playing' ? <LiveChip u={u} /> : null}
        {name ? <View style={st.videoName}><Text style={st.videoNameText} numberOfLines={1}>{name}</Text></View> : null}
      </View>
    </>
  );
}

function Identity({ u, s, i, num, days, store, t }: { u: Ui; s: SectionView; i: number; num: number | undefined; days: number | undefined; store: LiveStore; t: LiveStrings }): ReactElement {
  const st = look(u);
  const fast = store((x) => x.fast);
  const { width, height } = sizes(u).bigLogo;
  const name = s.name(i);
  const quality = qualityOf(name);
  const catchup = days ? (days === 1 ? t.catchupDay : t.catchupDays.replace('{n}', String(days))) : s.flags[i]! & RowFlag.archive ? t.archive : undefined;
  return (
    <View style={st.identity}>
      <LogoPlate u={u} src={s.icon(i)} name={name} width={width} height={height} wait={fast} />
      <View style={st.identityText}>
        <Text style={st.identityName} numberOfLines={1}>{num ? `${num}  ${name}` : name}</Text>
        {quality || catchup ? (
          <View style={st.chips}>
            {quality ? <View style={st.chip}><Text style={st.chipText}>{quality}</Text></View> : null}
            {catchup ? <View style={st.chip}><Text style={st.chipText}>{catchup}</Text></View> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** The stored guide once it is read, and what the row knows until then (or when only the provider's short guide has it). */
function Programmes({ u, i, stored, store, t }: { u: Ui; i: number; stored: readonly Programme[] | undefined; store: LiveStore; t: LiveStrings }): ReactElement {
  const st = look(u);
  const nn = store((x) => x.epg[i]);
  const nowSec = useNowSec();
  const row: Programme[] = [];
  if (nn?.now) row.push(nn.now);
  if (nn?.next) row.push(nn.next);
  const ahead = (ps: readonly Programme[]): Programme[] => ps.filter((p) => p.stop > nowSec);
  const fromStore = ahead(stored ?? []);
  const all = fromStore.length ? fromStore : ahead(row);
  const now = all[0] && all[0].start <= nowSec ? all[0] : undefined;
  const coming = (now ? all.slice(1) : all).slice(0, COMING_MAX);
  return (
    <>
      {now ? (
        <>
          <Text style={st.title} numberOfLines={2}>{now.title}</Text>
          <View style={st.times}>
            <Text style={st.timesText}>{`${fmtTime(now.start)}–${fmtTime(now.stop)}`}</Text>
            <View style={st.infoBar}><Progress u={u} value={progressOf(now, nowSec)} height={Math.max(3, u.px(6))} /></View>
            <Text style={st.timesText}>{t.minutesLeft.replace('{n}', String(minutesLeft(now.stop, nowSec)))}</Text>
          </View>
        </>
      ) : all.length || nn !== null ? null : <Text style={st.none}>{t.noInfo}</Text>}
      {coming.length ? <View style={st.divider} /> : null}
      <View style={st.coming} testID="live-coming">
        {coming.map((p) => (
          <View key={p.start} style={st.comingRow}>
            <Text style={st.comingTime}>{fmtTime(p.start)}</Text>
            <Text style={st.comingTitle} numberOfLines={1}>{p.title}</Text>
          </View>
        ))}
      </View>
    </>
  );
}

function Hint({ u, k, label }: { u: Ui; k: string; label: string }): ReactElement {
  const st = look(u);
  return (
    <View style={st.hint}>
      <View style={st.key}><Text style={st.keyText}>{k}</Text></View>
      <Text style={st.hintText}>{label}</Text>
    </View>
  );
}
