// Detail: provider detail (plot, cast, runtime, genres, backdrop), versions picker with canPlay verdicts, resume prompt,
// Play; series → seasons → episodes with progress, watched marks, "mark season watched" and a next-episode button
// (DESIGN §2.1, §4.1, §4.2, §5.3). Enrichment through services.meta (stretch) arrives after open and never blocks it.
// The provider detail is optional: title, versions, resume and Play render from the row as soon as it resolves; plot and
// cast appear only when data.detail() answers (it never does for plain M3U sources, degraded Xtream sources or a failed
// get_vod_info). Series without a provider detail take their episodes from the M3U (data.episodes, m3u-only mode).
//
// The item is of the `source` param (default: the active source, which never changes here). One that the parental rule
// hides shows the PIN instead of its data, and the provider is not asked about it. An index means something in one list
// only: when a refresh replaces the list, the item is found again by its ref (usePlace).
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { imageUrl } from '@monktv/meta-core';
import { useServices } from '../../services';
import { useHidden } from '../../data/access';
import type {
  DataClient, Episode, ItemKey, ItemRef, MetaView, MovieDetail, RowView, ScreenProps, Season, SectionView, SeriesDetail, SourceId,
} from '../../contracts';
import { CinemaPage, pageStyles } from '../../ui/page';
import { PillButton, focusIfLost } from '../../ui/press';
import { color, themed, useUi, type Ui } from '../../ui/theme';
import { PinPrompt } from '../../features/access/PinPrompt';
import { useUserTick, useVerdictRev } from '../../hooks/feeds';
import { episodeKeyOf, itemKeyOf, shouldResume } from '../../data/item-key';
import { fmt } from '../../lib/text';
import { ResumeButtons } from '../../features/title/actions';
import { displayName, playItem, rowGuard, rowLabel, useLockKey, type Kind, type RowGuard } from '../../features/library/library';
import { playTarget, sortEpisodes } from '../../features/library/progress';
import { versionLabel } from '../../features/library/versions';
import { strings, type DetailStrings } from '../../features/title/strings';
import { useLeave } from '../../hooks/leave';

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
/** `guard`: the lists of its source are not on this thread. */
interface Version { idx: number; row: RowView; label: string; guard?: RowGuard }
type Start = (r: RowView, idx: number, e: Episode | undefined, fromStart: boolean) => Promise<void>;
interface ShownVersion extends Version { verdict: Verdict }

const PAGE = 'detail-page';
/** An episode: one button and the space around it. */
const epRowHeight = (u: Ui): number => u.button + (u.stacked ? 10 : u.px(16));
const styles = themed((u) => StyleSheet.create({
  epRow: { flexDirection: 'row', alignItems: 'center', height: epRowHeight(u), paddingHorizontal: u.px(12) },
  bar: { height: Math.max(3, u.px(6)), borderRadius: 3, backgroundColor: color.s3, width: u.stacked ? 60 : u.px(240), marginLeft: 12, marginBottom: u.stacked ? 10 : u.px(16) },
  barFill: { height: Math.max(3, u.px(6)), borderRadius: 3, backgroundColor: color.accent },
  watched: { ...u.type.meta, color: color.text2, marginLeft: 12, marginBottom: u.stacked ? 10 : u.px(16) },
  castItem: { width: u.stacked ? 84 : u.px(150), marginRight: u.stacked ? 10 : u.px(20), marginBottom: u.stacked ? 10 : u.px(20) },
  castPhoto: { width: u.stacked ? 84 : u.px(150), height: u.stacked ? 126 : u.px(225), borderRadius: u.radius.chip, backgroundColor: color.s2, marginBottom: 6 },
}));

const noop = (): void => undefined;

/** Where the item of a stack entry is: its index in `section`, the name it had there and, once its row was read, its ref.
 *  Kept by the entry's params object, which stays the same while Player is on top. */
interface Place { idx: number; section: SectionView | undefined; name?: string; ref?: ItemRef }
const places = new WeakMap<object, Place>();
const placeAt = (idx: number, section: SectionView | undefined, ref?: ItemRef): Place => ({
  idx, section, ...(section && idx >= 0 && idx < section.count ? { name: section.name(idx) } : {}), ...(ref ? { ref } : {}),
});

/** The place now. `moving`: the list was replaced and the item is being looked up (`place` is still the one in the old
 *  list); idx -1: it is gone. Local lookups only. */
function usePlace(data: DataClient, source: SourceId | undefined, kind: Kind, params: ScreenProps['params']): { place: Place; moving: boolean; learn(r: RowView): boolean } {
  const section = useSyncExternalStore(
    useCallback((cb: () => void) => data.sync.on(cb), [data]),
    () => (source ? data.section(source, kind) : undefined),
  );
  const [own] = useState<object>(() => ({}));
  const entry = params ?? own;
  const [, setMoved] = useState(0);
  let place = places.get(entry) ?? placeAt(Number(params?.idx ?? -1), section);
  if (!place.ref && place.section !== section) {
    // Its row was never read: only a row with its name can be the same item.
    const next = placeAt(place.idx, section);
    place = place.name === undefined || next.name === place.name ? next : placeAt(-1, section);
  }
  places.set(entry, place);
  // Without the lists on this thread a refresh goes unseen: the item is looked up when the screen opens again.
  const [found, setFound] = useState(!place.ref || !!section);
  const { ref } = place;
  const moving = !!ref && (place.section !== section || !found);
  useEffect(() => {
    if (!moving || !ref) return;
    let live = true;
    void data.indexOf(ref).catch(() => -1).then((idx) => {
      if (!live) return;
      places.set(entry, placeAt(idx, section, ref));
      setFound(true);
      setMoved((n) => n + 1);
    });
    return () => { live = false; };
  }, [data, entry, moving, ref, section]);
  /** Whether `r`, read at the place's index, is the item: the worker may already have another list. */
  const learn = useCallback((r: RowView): boolean => {
    const p = places.get(entry);
    if (!p) return false;
    if (p.ref) return itemKeyOf(p.ref) === itemKeyOf(r.ref);
    if (p.name !== undefined && p.name !== r.name) return false;
    p.ref = r.ref;
    return true;
  }, [entry]);
  return { place, moving, learn };
}

/** The film and its other versions: the worker's group, in its order; the film alone when that is not known. */
async function readVersions(data: DataClient, section: SectionView | undefined, idx: number, film: RowView): Promise<Version[]> {
  const { source } = film.ref;
  const labelOf = (row: RowView, i: number): string => (section ? versionLabel(section, i) : rowLabel(row));
  const alone = [{ idx, row: film, label: labelOf(film, idx) }];
  try {
    const group = await data.groupOf(source, 'movie', idx);
    if (group.length < 2 || group.indexOf(idx) < 0) return alone;
    const all = await Promise.all(group.map(async (i): Promise<Version> => {
      const row = i === idx ? film : await data.row(source, 'movie', i);
      const v = { idx: i, row, label: labelOf(row, i) };
      if (section || i === idx) return v;
      const guard = rowGuard(data, source, 'movie', i);
      await guard.check(row);                             // its answer is guard.ok()
      return { ...v, guard };
    }));
    // The worker already has another list: its event is on its way, and the versions are read again.
    return section && all.some((v) => v.row.name !== section.name(v.idx)) ? alone : all;
  } catch (_e) { return alone; }
}

export function Screen({ params, nav }: ScreenProps): ReactElement {
  const { data, target, locale } = useServices();
  const st = pageStyles(useUi(target.deviceClass));
  const s = strings[locale];
  const kind: Kind = params?.kind === 'series' ? 'series' : 'movie';
  const source = typeof params?.source === 'string' ? params.source as SourceId : data.activeSource();
  const { place, moving, learn } = usePlace(data, source, kind, params);
  const { idx, section } = place;
  const lock = useLockKey(data);
  const guard = useMemo(() => (source ? rowGuard(data, source, kind, idx) : undefined), [data, source, kind, idx]);
  // Lists that are not on this thread: the worker says whether the row is hidden, before anything of it is shown.
  const [checked, setChecked] = useState<{ guard: RowGuard; lock: string; missing?: boolean } | undefined>();
  const missing = !source || idx < 0 || (!!section && idx >= section.count);
  // While the item moves, its old index says nothing about the new list: the page stays as it was, unless the lock changes.
  const shown = useRef<string | undefined>(undefined);
  const open = !missing && !!guard && (moving ? shown.current === lock : guard.ok());
  useEffect(() => { if (!moving || !open) shown.current = open ? lock : undefined; }, [moving, open, lock]);
  const ask = !!guard && !moving && !open && !missing && !section;
  useEffect(() => {
    if (!ask || !guard || !source) return;
    let live = true;
    data.row(source, kind, idx).then((r) => guard.check(r)).then(() => { if (live) setChecked({ guard, lock }); },
      () => { if (live) setChecked({ guard, lock, missing: true }); });
    return () => { live = false; };
  }, [ask, guard, data, source, kind, idx, lock]);
  const answer = checked && checked.guard === guard && checked.lock === lock ? checked : undefined;
  const locked = !open && !moving && !missing && (!ask || (!!answer && !answer.missing));
  useEffect(() => { if (locked) focusIfLost('detail-pin'); }, [locked]);

  // Its own component: locking drops everything it knows and the answers it waits for, and stops a play that is starting.
  if (open && source && guard) {
    return <DetailPage key={`${source}|${kind}|${String(params?.idx)}`} guard={guard} source={source} kind={kind} section={section} idx={idx} learn={learn} nav={nav} />;
  }
  return (
    <View testID="screen-detail" style={[st.root, st.body]}>
      <Text style={st.message} testID={locked ? 'detail-locked' : undefined}>{locked ? s.locked : missing || answer?.missing ? s.error : s.loading}</Text>
      {locked ? <PinPrompt testID="detail-pin" onUnlocked={noop} /> : null}
    </View>
  );
}

/** `idx` is the item's row in `section`; both change together. */
function DetailPage({ guard, source, kind, section, idx, learn, nav }: {
  guard: RowGuard; source: SourceId; kind: Kind; section: SectionView | undefined; idx: number; learn(r: RowView): boolean; nav: ScreenProps['nav'];
}): ReactElement {
  const services = useServices();
  const { data, playback, target, locale } = services;
  const s = strings[locale];
  const u = useUi(target.deviceClass);
  const st = pageStyles(u), own = styles(u);
  useUserTick(data.user);
  const lock = useLockKey(data);

  const [row, setRow] = useState<RowView | undefined>();
  const [detail, setDetail] = useState<MovieDetail | SeriesDetail | undefined>();
  const [failed, setFailed] = useState(false);
  const [meta, setMeta] = useState<MetaView | undefined>();
  /** Their indexes are rows of `of`. */
  const [versions, setVersions] = useState<{ of: SectionView | undefined; list: readonly Version[] }>({ of: section, list: [] });
  const [selected, setSelected] = useState<ItemKey | undefined>();
  const [season, setSeason] = useState<number | undefined>();
  const [locs, setLocs] = useState<Map<string, Loc> | undefined>();
  // Verdicts that land after open update the versions picker.
  const verdictRev = useVerdictRev(playback);
  const { blocked } = useHidden(data, source, versions.of);
  const shownVersions = useMemo(() => versions.list.filter((v) => (v.guard ? v.guard.ok() : !blocked?.[v.idx]))
    .map((v) => ({ ...v, verdict: playback.canPlay(v.row) })), [versions, blocked, lock, playback, verdictRev]);

  useEffect(() => {
    let live = true;
    const going = (): boolean => live && guard.ok();     // an answer may come before this page is gone
    (async () => {
      const r = await data.row(source, kind, idx);
      if (!going()) return;
      if (!learn(r)) { setFailed(true); return; }        // read again when the list it belongs to arrives
      setFailed(false);
      setRow(r);
      if (kind === 'movie') {
        const list = await readVersions(data, section, idx, r);
        if (!going()) return;
        setVersions({ of: section, list });
      }
      // Optional: a missing or failing provider detail never hides Play.
      const d = await data.detail(r.ref).catch(() => undefined);
      if (!going()) return;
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
  }, [data, guard, source, section, kind, idx, learn, services.meta]);

  const leave = useLeave();
  const start = useCallback<Start>((r, i, episode, fromStart) => {
    // A refresh is on its way through this page: the index is of the old list.
    if (data.section(source, kind) !== section || (kind === 'movie' && versions.of !== section)) return Promise.resolve();
    const loc = episode && locs ? locs.get(String(episode.rid)) : undefined;
    return playItem({ data, playback }, nav, leave, { row: r, idx: i, fromStart, ...(episode ? { episode } : {}), ...(loc ? { loc } : {}) });
  }, [data, playback, nav, locs, leave, source, kind, section, versions]);

  // Play is there as soon as the row is; a series has its buttons once its episodes are known.
  const ready = !!row && (kind === 'movie' || !!(detail && 'episodes' in detail));
  useEffect(() => { if (ready) focusIfLost(PAGE, PAGE); }, [ready]);

  if (!row) { // a later read that fails keeps what is shown
    return <View testID="screen-detail" style={[st.root, st.body]}><Text style={st.message}>{failed ? s.error : s.loading}</Text></View>;
  }

  const dc = target.deviceClass;
  const plot = meta?.overview ?? detail?.plot;
  const backdrop = meta?.backdrop ? imageUrl(meta.backdrop, 'backdrop', dc) : detail?.backdrops?.[0] ? imageUrl(detail.backdrops[0], 'backdrop', dc) : undefined;
  const castNames = meta?.cast?.length ? meta.cast : (detail?.cast ?? []).map((name) => ({ name, photo: undefined }));
  const usesTmdb = !!meta && Object.keys(meta.sources).some((k) => meta.sources[k as keyof MetaView['sources']] === 'tmdb');
  const named = displayName(section ? section.name(idx) : row.name);
  const year = meta?.year ?? named.year;
  const info: string[] = year ? [String(year)] : [];
  if (detail && 'runtimeSec' in detail && detail.runtimeSec) info.push(fmt(s.minutes, { n: Math.round(detail.runtimeSec / 60) }));
  const genres = meta?.genres ?? detail?.genres;
  if (genres?.length) info.push(genres.join(', '));
  if (meta?.ratings?.imdb) info.push(fmt(s.imdb, { r: meta.ratings.imdb.toFixed(1) }));
  const director = meta?.director?.join(', ') ?? (detail && 'director' in detail ? detail.director : undefined);
  const poster = meta?.poster ?? (section ? section.icon(idx) : row.logo);

  return (
    <CinemaPage testID="screen-detail" focusKey={PAGE} id="detail" title={meta?.title ?? named.title} info={info} overview={plot} backdrop={backdrop}
      logo={meta?.logo ? imageUrl(meta.logo, 'logo', dc) : undefined} poster={poster ? imageUrl(poster, 'poster-focused', dc) : undefined}
      credits={director ? [`${s.director}: ${director}`] : undefined}>
      {kind === 'movie'
        ? <MovieActions s={s} versions={shownVersions} selected={selected} onSelect={setSelected} fallback={{ idx, row }} start={start} />
        : detail && 'episodes' in detail
          ? <SeriesPart s={s} row={row} idx={idx} detail={detail} season={season} onSeason={setSeason} start={start} />
          : null}
      {castNames.length ? <>
        <Text style={st.h2} accessibilityRole="header">{s.cast}</Text>
        <View style={st.row} testID="detail-cast">
          {castNames.slice(0, 12).map((c, k) => (
            <View key={k} style={own.castItem}>
              {c.photo ? <Image source={{ uri: imageUrl(c.photo, 'cast', dc) }} style={own.castPhoto} resizeMode="cover" /> : null}
              <Text style={st.note} numberOfLines={2}>{c.name}</Text>
            </View>
          ))}
        </View>
      </> : null}
      {usesTmdb ? <Text style={st.attribution} testID="tmdb-attribution">{s.tmdbAttribution}</Text> : null}
    </CinemaPage>
  );
}

function verdictText(s: DetailStrings, v: Verdict): string {
  return v === 'yes' ? s.playable : v === 'no' ? s.notPlayable : s.unknownPlayable;
}
/** Only a refusal is shown; the other verdicts are there for screen readers. */
function VerdictLine({ s, v, focused, testID }: { s: DetailStrings; v: Verdict; focused?: boolean; testID: string }): ReactElement {
  const st = pageStyles(useUi(useServices().target.deviceClass));
  return <Text style={v === 'no' ? [st.warn, focused ? st.warnFocused : null] : st.hidden} testID={testID}>{verdictText(s, v)}</Text>;
}

function MovieActions({ s, versions, selected, onSelect, fallback, start }: {
  s: DetailStrings; versions: readonly ShownVersion[]; selected: ItemKey | undefined; onSelect(key: ItemKey): void; fallback: Pick<Version, 'idx' | 'row'>; start: Start;
}): ReactElement {
  const { data: { user }, target } = useServices();
  const st = pageStyles(useUi(target.deviceClass));
  // The selected version may have been hidden meanwhile.
  const chosen = selected ?? itemKeyOf(fallback.row.ref);
  const current = versions.find((v) => itemKeyOf(v.row.ref) === chosen) ?? fallback;
  const key = itemKeyOf(current.row.ref);
  return (
    <View>
      <ResumeButtons progress={user.progress(key)} watched={user.isWatched(key)} onPlay={(fs) => void start(current.row, current.idx, undefined, fs)} testPrefix="movie" />
      {versions.length > 1 ? <>
        <Text style={st.h2} accessibilityRole="header">{s.versions}</Text>
        <View style={st.row} testID="versions">
          {versions.map((v) => (
            <PillButton key={itemKeyOf(v.row.ref)} label={v.label} active={v.idx === current.idx} onPress={() => onSelect(itemKeyOf(v.row.ref))} testID={`version-${v.idx}`}>
              {(focused) => <VerdictLine s={s} v={v.verdict} focused={focused} testID={`version-verdict-${v.idx}`} />}
            </PillButton>
          ))}
        </View>
      </> : versions[0] && versions[0].verdict !== 'yes'
        ? <VerdictLine s={s} v={versions[0].verdict} testID={`version-verdict-${versions[0].idx}`} />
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

function SeriesPart({ s, row, idx, detail, season, onSeason, start }: {
  s: DetailStrings; row: RowView; idx: number; detail: SeriesDetail; season: number | undefined; onSeason(n: number): void; start: Start;
}): ReactElement {
  const { data, target } = useServices();
  const u = useUi(target.deviceClass);
  const st = pageStyles(u), own = styles(u);
  const rowH = epRowHeight(u);
  const list = useRef<LegendListRef>(null);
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
    else void start(row, idx, e, false);
  }, [row, idx, user, start]);
  const markSeason = useCallback(() => {
    void user.setWatched(eps.map((e) => episodeKeyOf(row.ref, e.rid)), true);
  }, [eps, row.ref, user]);
  const renderItem = useCallback(({ item, index }: { item: Episode; index: number }) => {
    const key = episodeKeyOf(row.ref, item.rid);
    const p = user.progress(key);
    const w = user.isWatched(key);
    const frac = p && p.dur > 0 ? Math.min(1, p.pos / p.dur) : 0;
    return (
      <View style={own.epRow} testID={`episode-${String(item.rid)}`} dataSet={{ watched: w ? 1 : 0 }}>
        <PillButton label={`${fmt(s.episode, { s: item.season, e: item.ep })}${item.title ? `  ${item.title}` : ''}`} onPress={() => openEpisode(item)}
          // The list scrolls inside the page: it follows the remote too.
          onFocus={() => { void list.current?.scrollToIndex({ index, animated: false, viewPosition: 0.5 }); }}
          testID={`episode-play-${String(item.rid)}`} />
        {w ? <Text style={own.watched} testID={`episode-watched-${String(item.rid)}`}>{`✓ ${s.watched}`}</Text>
          : frac > 0 ? <View style={own.bar}><View style={[own.barFill, { width: `${Math.round(frac * 100)}%` }]} /></View> : null}
      </View>
    );
  }, [row.ref, user, s, openEpisode, tick, own]);
  return (
    <View>
      {next ? <View style={st.row}><PillButton primary label={fmt(s.nextEpisode, { s: next.season, e: next.ep })} onPress={() => openEpisode(next)} testID="next-episode" /></View> : null}
      {prompt ? <ResumeButtons progress={user.progress(episodeKeyOf(row.ref, prompt.rid))} watched={false}
        onPlay={(fs) => { setPrompt(undefined); void start(row, idx, prompt, fs); }} testPrefix="episode" /> : null}
      <Text style={st.h2} accessibilityRole="header">{s.seasons}</Text>
      <View style={st.row}>
        {seasons.map((x) => <PillButton key={x.n} label={x.name ?? fmt(s.season, { n: x.n })} active={x.n === cur} onPress={() => onSeason(x.n)} testID={`season-${x.n}`} />)}
        <PillButton label={s.markSeasonWatched} onPress={markSeason} testID="mark-season" />
      </View>
      {eps.length
        ? <View style={{ height: Math.min(eps.length, 8) * rowH }} testID="episodes">
            <LegendList ref={list} data={eps} renderItem={renderItem} keyExtractor={(e) => String(e.rid)} getFixedItemSize={() => rowH}
              estimatedItemSize={rowH} extraData={tick} style={{ flex: 1 }} key={String(cur)} />
          </View>
        : <Text style={st.dim}>{s.noEpisodes}</Text>}
    </View>
  );
}
