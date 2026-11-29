// Detail: provider detail (plot, cast, runtime, genres, backdrop), versions picker with canPlay verdicts, resume prompt,
// Play; series → seasons → episodes with progress, watched marks, "mark season watched" and a next-episode button
// (DESIGN §2.1, §4.1, §4.2, §5.3). Enrichment through services.meta (stretch) arrives after open and never blocks it.
// The provider detail is optional: title, versions, resume and Play render from the row as soon as it resolves; plot and
// cast appear only when data.detail() answers (it never does for plain M3U sources, degraded Xtream sources or a failed
// get_vod_info). Series without a provider detail take their episodes from the M3U (data.episodes, m3u-only mode).
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LegendList } from '@legendapp/list/react-native';
import { imageUrl } from '@tuo/meta-core';
import { useServices } from '../../services';
import type {
  DataClient, Episode, ItemRef, MediaKind, MetaView, MovieDetail, ProgressEntry, RowView, ScreenProps, Season, SeriesDetail,
} from '../../contracts';
import { colors } from '../movies/grid';
import { useUserTick, useVerdictRev } from '../movies/hooks';
import { episodeKeyOf, itemKeyOf, shouldResume } from '../../data/item-key';
import { clock, playTarget, sortEpisodes } from './progress';
import { versionLabel, versionsOf } from './versions';
import { strings, fmt, type DetailStrings } from './strings';
import { FocusButton } from './ui';
import { useStartPlay } from '../start-play';

type Verdict = 'yes' | 'no' | 'unknown';
type Loc = NonNullable<RowView['loc']>;
/** Episodes from the M3U (not in §5.18; clients that have them expose `episodes(ref)`). */
type EpisodeSource = { episodes?(ref: ItemRef): Promise<readonly { rid: Episode['rid']; season: number; ep: number; title?: string; ext?: number; loc: Loc }[]> };

/** m3u-only series: episodes (and their locators) from the data layer, or none. */
export async function m3uEpisodes(data: DataClient, ref: ItemRef): Promise<{ episodes: Episode[]; locs: Map<string, Loc> }> {
  const f = (data as DataClient & EpisodeSource).episodes;
  const rows = typeof f === 'function' ? await f.call(data, ref).catch(() => []) : [];
  const locs = new Map<string, Loc>();
  const episodes = rows.map((e) => {
    locs.set(String(e.rid), e.loc);
    return { rid: e.rid, season: e.season, ep: e.ep, ...(e.title ? { title: e.title } : {}), ...(e.ext !== undefined ? { ext: e.ext } : {}) };
  });
  return { episodes, locs };
}
interface Version { idx: number; row: RowView; verdict: Verdict; label: string }

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: 32 },
  title: { color: colors.text, fontSize: 30, fontWeight: '700', marginBottom: 8 },
  meta: { color: colors.dim, fontSize: 15, marginBottom: 12 },
  plot: { color: colors.text, fontSize: 16, lineHeight: 24, marginBottom: 16, maxWidth: 900 },
  h2: { color: colors.text, fontSize: 18, fontWeight: '600', marginTop: 12, marginBottom: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  verdict: { color: colors.dim, fontSize: 12, marginTop: 2 },
  epRow: { flexDirection: 'row', alignItems: 'center', height: 56 },
  bar: { height: 4, backgroundColor: colors.placeholder, width: 160, marginLeft: 12 },
  barFill: { height: 4, backgroundColor: colors.focus },
  attribution: { color: colors.dim, fontSize: 11, marginTop: 24 },
});

const EP_ROW_H = 64;

export function Screen({ params, nav }: ScreenProps): ReactElement {
  const services = useServices();
  const { data, playback, target, locale } = services;
  const s = strings[locale];
  const kind: Extract<MediaKind, 'movie' | 'series'> = params?.kind === 'series' ? 'series' : 'movie';
  const idx = Number(params?.idx ?? -1);
  const source = data.activeSource();
  const section = source ? data.section(source, kind) : undefined;
  useUserTick(data.user);

  const [row, setRow] = useState<RowView | undefined>();
  const [detail, setDetail] = useState<MovieDetail | SeriesDetail | undefined>();
  const [failed, setFailed] = useState(false);
  const [meta, setMeta] = useState<MetaView | undefined>();
  const [versions, setVersions] = useState<Version[]>([]);
  const [selected, setSelected] = useState(0);
  const [season, setSeason] = useState<number | undefined>();
  const [locs, setLocs] = useState<Map<string, Loc> | undefined>();
  // Verdicts that land after open update the versions picker.
  const verdictRev = useVerdictRev(playback);
  useEffect(() => {
    setVersions((vs) => (vs.length ? vs.map((v) => ({ ...v, verdict: playback.canPlay(v.row) })) : vs));
  }, [verdictRev, playback]);

  useEffect(() => {
    if (!source || !section || !(idx >= 0 && idx < section.count)) { setFailed(true); return; }
    let live = true;
    (async () => {
      const r = await data.row(source, kind, idx);
      if (!live) return;
      setRow(r);
      if (kind === 'movie') {
        const group = versionsOf(section, idx);
        const rows = group.length > 1 ? await Promise.all(group.map((j) => (j === idx ? r : data.row(source, 'movie', j)))) : [r];
        if (!live) return;
        setVersions(rows.map((vr, k) => ({ idx: group[k]!, row: vr, verdict: playback.canPlay(vr), label: versionLabel(section, group[k]!) })));
        setSelected(Math.max(0, group.indexOf(idx)));
      }
      // Optional: a missing or failing provider detail never hides Play.
      const d = await data.detail(r.ref).catch(() => undefined);
      if (!live) return;
      if (d) setDetail(d);
      // Stretch: enrichment after open (logo, ratings, cast photos, localized plot). Failures are non-fatal.
      services.meta?.view(r.ref, r, d).then((m) => { if (live && m) setMeta(m); }, () => {});
      if (kind === 'series' && !(d && 'episodes' in d && d.episodes.length)) {
        const m3u = await m3uEpisodes(data, r.ref);
        if (!live || !m3u.episodes.length) return;
        setLocs(m3u.locs);
        setDetail(Object.assign({ ref: r.ref, seasons: [] }, d, { episodes: m3u.episodes }) as SeriesDetail);
      }
    })().catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [data, source, section, kind, idx, playback, services.meta]);

  const startPlay = useStartPlay(playback);
  const start = useCallback((r: RowView, episode: Episode | undefined, fromStart: boolean) => startPlay(async (press) => {
    const key = episode ? episodeKeyOf(r.ref, episode.rid) : itemKeyOf(r.ref);
    const p = data.user.progress(key);
    // PlayRequest carries no start offset (§5.18): "start over" resets the stored position the controller resumes from.
    if (fromStart && p) await data.user.setProgress(key, { pos: 0, dur: p.dur, at: Date.now() });
    if (!press.current()) return;
    void data.user.pushHistory(itemKeyOf(r.ref));
    // m3u-only episodes play from their own locator.
    const loc = episode && locs ? locs.get(String(episode.rid)) : undefined;
    const row = loc ? Object.assign({}, r, { loc, ext: episode!.ext ?? r.ext }) : r;
    await press.play({ ref: r.ref, row, ...(episode ? { episode: { rid: episode.rid, ...(episode.ext !== undefined ? { ext: episode.ext } : {}) } } : {}) });
    if (!press.current()) return;
    press.finish();
    nav.push('player');
  }), [data.user, nav, locs, startPlay]);

  if (failed) return <View testID="screen-detail" style={st.root}><Text style={[st.meta, st.body]}>{s.error}</Text></View>;
  if (!row || !section) return <View testID="screen-detail" style={st.root}><Text style={[st.meta, st.body]}>{s.loading}</Text></View>;

  const dc = target.deviceClass;
  const plot = meta?.overview ?? detail?.plot;
  const backdrop = meta?.backdrop ? imageUrl(meta.backdrop, 'backdrop', dc) : detail?.backdrops?.[0] ? imageUrl(detail.backdrops[0], 'backdrop', dc) : undefined;
  const castNames = meta?.cast?.length ? meta.cast : (detail?.cast ?? []).map((name) => ({ name, photo: undefined }));
  const usesTmdb = !!meta && Object.keys(meta.sources).some((k) => meta.sources[k as keyof MetaView['sources']] === 'tmdb');
  const info: string[] = [];
  if (detail && 'runtimeSec' in detail && detail.runtimeSec) info.push(fmt(s.minutes, { n: Math.round(detail.runtimeSec / 60) }));
  const genres = meta?.genres ?? detail?.genres;
  if (genres?.length) info.push(genres.join(', '));
  if (meta?.ratings?.imdb) info.push(fmt(s.imdb, { r: meta.ratings.imdb.toFixed(1) }));
  const director = meta?.director?.join(', ') ?? (detail && 'director' in detail ? detail.director : undefined);

  return (
    <View testID="screen-detail" style={st.root}>
      {backdrop ? <Image source={{ uri: backdrop }} style={StyleSheet.absoluteFillObject} resizeMode="cover" dataSet={{ uri: backdrop }} testID="detail-backdrop" /> : null}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={st.body}>
        {meta?.logo
          ? <Image source={{ uri: imageUrl(meta.logo, 'logo', dc) }} style={{ width: 300, height: 120 }} resizeMode="contain" accessibilityLabel={row.name} testID="detail-logo" />
          : <Text style={st.title} accessibilityRole="header" testID="detail-title">{meta?.title ?? section.name(idx)}</Text>}
        {info.length ? <Text style={st.meta} testID="detail-info">{info.join(' · ')}</Text> : null}
        {plot ? <Text style={st.plot} testID="detail-plot">{plot}</Text> : null}
        {kind === 'movie'
          ? <MovieActions s={s} versions={versions} selected={selected} onSelect={setSelected} fallback={row} start={start} progressOf={(r) => data.user.progress(itemKeyOf(r.ref))}
              watched={(r) => data.user.isWatched(itemKeyOf(r.ref))} />
          : detail && 'episodes' in detail
            ? <SeriesPart s={s} row={row} detail={detail} season={season} onSeason={setSeason} start={start} />
            : null}
        {director ? <Text style={st.meta}>{`${s.director}: ${director}`}</Text> : null}
        {castNames.length ? <>
          <Text style={st.h2}>{s.cast}</Text>
          <View style={st.row} testID="detail-cast">
            {castNames.slice(0, 12).map((c, k) => (
              <View key={k} style={{ width: 96, marginRight: 12, marginBottom: 12 }}>
                {c.photo ? <Image source={{ uri: imageUrl(c.photo, 'cast', dc) }} style={{ width: 96, height: 144, borderRadius: 4 }} resizeMode="cover" /> : null}
                <Text style={st.verdict} numberOfLines={2}>{c.name}</Text>
              </View>
            ))}
          </View>
        </> : null}
        {usesTmdb ? <Text style={st.attribution} testID="tmdb-attribution">{s.tmdbAttribution}</Text> : null}
      </ScrollView>
    </View>
  );
}

function verdictText(s: DetailStrings, v: Verdict): string {
  return v === 'yes' ? s.playable : v === 'no' ? s.notPlayable : s.unknownPlayable;
}

function ResumeButtons({ s, progress, watched, onPlay, testPrefix }:
  { s: DetailStrings; progress: ProgressEntry | undefined; watched: boolean; onPlay(fromStart: boolean): void; testPrefix: string }): ReactElement {
  if (shouldResume(progress, watched)) {
    return (
      <View style={st.row} testID={`${testPrefix}-resume-prompt`}>
        <FocusButton primary label={fmt(s.resumeFrom, { t: clock(progress!.pos) })} onPress={() => onPlay(false)} testID={`${testPrefix}-resume`} />
        <FocusButton label={s.startOver} onPress={() => onPlay(true)} testID={`${testPrefix}-start-over`} />
      </View>
    );
  }
  return <View style={st.row}><FocusButton primary label={s.play} onPress={() => onPlay(false)} testID={`${testPrefix}-play`} /></View>;
}

function MovieActions({ s, versions, selected, onSelect, fallback, start, progressOf, watched }: {
  s: DetailStrings; versions: readonly Version[]; selected: number; onSelect(k: number): void; fallback: RowView;
  start(r: RowView, e: Episode | undefined, fromStart: boolean): Promise<void>;
  progressOf(r: RowView): ProgressEntry | undefined; watched(r: RowView): boolean;
}): ReactElement {
  const current = versions[selected]?.row ?? fallback;
  return (
    <View>
      <ResumeButtons s={s} progress={progressOf(current)} watched={watched(current)} onPlay={(fs) => void start(current, undefined, fs)} testPrefix="movie" />
      {versions.length > 1 ? <>
        <Text style={st.h2}>{s.versions}</Text>
        <View style={st.row} testID="versions">
          {versions.map((v, k) => (
            <FocusButton key={v.idx} label={v.label} active={k === selected} onPress={() => onSelect(k)} testID={`version-${v.idx}`}>
              <Text style={st.verdict} testID={`version-verdict-${v.idx}`}>{verdictText(s, v.verdict)}</Text>
            </FocusButton>
          ))}
        </View>
      </> : versions[0] && versions[0].verdict !== 'yes'
        ? <Text style={st.verdict} testID={`version-verdict-${versions[0].idx}`}>{verdictText(s, versions[0].verdict)}</Text>
        : null}
    </View>
  );
}

/** Seasons from the detail, or derived from the episodes when the provider sent none (§2.1 SeriesDetail). */
function seasonsOf(d: SeriesDetail): Season[] {
  if (d.seasons.length) return d.seasons.slice().sort((a, b) => a.n - b.n);
  const counts = new Map<number, number>();
  for (const e of d.episodes) counts.set(e.season, (counts.get(e.season) ?? 0) + 1);
  return Array.from(counts, ([n, count]) => ({ n, count })).sort((a, b) => a.n - b.n);
}

function SeriesPart({ s, row, detail, season, onSeason, start }: {
  s: DetailStrings; row: RowView; detail: SeriesDetail; season: number | undefined; onSeason(n: number): void;
  start(r: RowView, e: Episode | undefined, fromStart: boolean): Promise<void>;
}): ReactElement {
  const { data } = useServices();
  const user = data.user;
  const tick = useUserTick(user);
  const seasons = useMemo(() => seasonsOf(detail), [detail]);
  const ordered = useMemo(() => sortEpisodes(detail.episodes), [detail]);
  const next = playTarget(row.ref, ordered, user);
  // The season shown first is the next-up episode's, fixed at open so marking a season does not move the list.
  const [initialSeason] = useState(() => next?.season ?? seasons[0]?.n);
  const cur = season ?? initialSeason;
  const eps = useMemo(() => ordered.filter((e) => e.season === cur), [ordered, cur]);
  const [prompt, setPrompt] = useState<Episode | undefined>();
  const openEpisode = useCallback((e: Episode) => {
    const key = episodeKeyOf(row.ref, e.rid);
    if (shouldResume(user.progress(key), user.isWatched(key))) setPrompt(e);
    else void start(row, e, false);
  }, [row, user, start]);
  const markSeason = useCallback(() => {
    void user.setWatched(eps.map((e) => episodeKeyOf(row.ref, e.rid)), true);
  }, [eps, row.ref, user]);
  const renderItem = useCallback(({ item }: { item: Episode }) => {
    const key = episodeKeyOf(row.ref, item.rid);
    const p = user.progress(key);
    const w = user.isWatched(key);
    const frac = p && p.dur > 0 ? Math.min(1, p.pos / p.dur) : 0;
    return (
      <View style={st.epRow} testID={`episode-${String(item.rid)}`} dataSet={{ watched: w ? 1 : 0 }}>
        <FocusButton label={`${fmt(s.episode, { s: item.season, e: item.ep })}${item.title ? `  ${item.title}` : ''}`} onPress={() => openEpisode(item)}
          testID={`episode-play-${String(item.rid)}`} />
        {w ? <Text style={st.verdict} testID={`episode-watched-${String(item.rid)}`}>{`✓ ${s.watched}`}</Text>
          : frac > 0 ? <View style={st.bar}><View style={[st.barFill, { width: 160 * frac }]} /></View> : null}
      </View>
    );
  }, [row.ref, user, s, openEpisode, tick]);
  return (
    <View>
      {next ? <View style={st.row}><FocusButton primary label={fmt(s.nextEpisode, { s: next.season, e: next.ep })} onPress={() => openEpisode(next)} testID="next-episode" /></View> : null}
      {prompt ? <ResumeButtons s={s} progress={user.progress(episodeKeyOf(row.ref, prompt.rid))} watched={false}
        onPlay={(fs) => { setPrompt(undefined); void start(row, prompt, fs); }} testPrefix="episode" /> : null}
      <Text style={st.h2}>{s.seasons}</Text>
      <View style={st.row}>
        {seasons.map((x) => <FocusButton key={x.n} label={x.name ?? fmt(s.season, { n: x.n })} active={x.n === cur} onPress={() => onSeason(x.n)} testID={`season-${x.n}`} />)}
      </View>
      <View style={st.row}><FocusButton label={s.markSeasonWatched} onPress={markSeason} testID="mark-season" /></View>
      {eps.length
        ? <View style={{ height: Math.min(eps.length, 8) * EP_ROW_H }} testID="episodes">
            <LegendList data={eps} renderItem={renderItem} keyExtractor={(e) => String(e.rid)} getFixedItemSize={() => EP_ROW_H}
              estimatedItemSize={EP_ROW_H} extraData={tick} style={{ flex: 1 }} key={String(cur)} />
          </View>
        : <Text style={st.verdict}>{s.noEpisodes}</Text>}
    </View>
  );
}
