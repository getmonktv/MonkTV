// Home: Continue watching (movies + the next unwatched episode per series), favorite channels with now/next, recently
// added movies and series via order('added') (DESIGN §2.1, §5.3). At most ROW_LIMIT cells per row (≤ 60 posters, §4.5).
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useServices } from '../../services';
import type { MediaKind, ScreenProps, SectionView, SourceId } from '../../contracts';
import { ALL, cellSize, gridView, hotRow, posterUrl } from '../movies/model';
import { createGridStore, type GridStore } from '../movies/store';
import { PosterCell, colors, type CellContext } from '../movies/grid';
import { useSyncStatus, useUserTick, useVerdictRev } from '../movies/hooks';
import { strings as gridStrings } from '../movies/strings';
import { fmt } from '../detail/strings';
import { FocusButton } from '../detail/ui';
import { useStartPlay } from '../start-play';
import { ROW_LIMIT, continueWatching, favoriteChannels, indexLookup, type ContinueItem, type FavoriteChannel } from './model';
import { strings } from './strings';

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: 24 },
  h2: { color: colors.text, fontSize: 20, fontWeight: '600', marginTop: 16, marginBottom: 10 },
  dim: { color: colors.dim, fontSize: 13 },
  bar: { height: 4, backgroundColor: colors.placeholder, marginTop: 4 },
  barFill: { height: 4, backgroundColor: colors.focus },
});

export function Screen({ nav }: ScreenProps): ReactElement {
  const services = useServices();
  const { data, playback, target, locale } = services;
  const s = strings[locale];
  const source = data.activeSource();
  const sync = useSyncStatus(data);
  const tick = useUserTick(data.user);
  const movies = useMemo(() => (source ? data.section(source, 'movie') : undefined), [data, source, sync]);
  const series = useMemo(() => (source ? data.section(source, 'series') : undefined), [data, source, sync]);
  const indexOf = useMemo(() => indexLookup(data), [data]);

  const [cont, setCont] = useState<ContinueItem[]>([]);
  const [favs, setFavs] = useState<FavoriteChannel[]>([]);
  useEffect(() => {
    if (!source || !indexOf) return;
    let live = true;
    continueWatching(data, source, indexOf).then((c) => { if (live) setCont(c); }, () => {});
    favoriteChannels(data, source, indexOf).then((f) => { if (live) setFavs(f); }, () => {});
    return () => { live = false; };
  }, [data, source, indexOf, tick]);

  const live = source ? data.section(source, 'live') : undefined;
  const startPlay = useStartPlay(playback);
  const openChannel = (f: FavoriteChannel) => {
    if (!source) return;
    void startPlay(async (r) => {
      const row = await data.row(source, 'live', f.idx);
      if (!r.current()) return;
      await r.play({ ref: row.ref, row, idx: f.idx });
      if (!r.current()) return;
      r.finish();
      nav.push('player');
    });
  };

  if (!source) return <View testID="screen-home" style={st.root}><Text style={[st.dim, st.body]}>{s.empty}</Text></View>;
  return (
    <View testID="screen-home" style={st.root}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={st.body}>
        {cont.length ? <>
          <Text style={st.h2} accessibilityRole="header">{s.continueWatching}</Text>
          <ScrollView horizontal testID="home-continue">
            {cont.map((c) => {
              const sec = c.kind === 'movie' ? movies : series;
              if (!sec) return null;
              const uri = posterUrl(sec.icon(c.idx), target.deviceClass);
              const cell = cellSize(target.deviceClass);
              const frac = c.progress && c.progress.dur > 0 ? Math.min(1, c.progress.pos / c.progress.dur) : 0;
              const label = c.episode ? `${sec.name(c.idx)} · ${fmt(s.episode, { s: c.episode.season, e: c.episode.ep })}` : sec.name(c.idx);
              return (
                <View key={`${c.kind}:${c.idx}`} style={{ width: cell.width, marginRight: cell.gap }} testID={`continue-${c.kind}-${c.idx}`}>
                  <FocusButton label={label} onPress={() => nav.push('detail', { kind: c.kind, idx: c.idx })} testID={`continue-open-${c.kind}-${c.idx}`}>
                    {uri ? <Image source={{ uri, width: cell.width, height: cell.posterHeight }} style={{ width: cell.width - 36, height: (cell.width - 36) * 1.5 }} resizeMode="cover" /> : null}
                  </FocusButton>
                  <View style={st.bar}><View style={[st.barFill, { width: `${Math.round(frac * 100)}%` }]} /></View>
                </View>
              );
            })}
          </ScrollView>
        </> : null}
        {favs.length && live ? <>
          <Text style={st.h2} accessibilityRole="header">{s.favorites}</Text>
          <ScrollView horizontal testID="home-favorites">
            {favs.map((f) => (
              <View key={f.idx} style={{ width: 240, marginRight: 12 }} testID={`fav-${f.idx}`}>
                <FocusButton label={live.name(f.idx)} onPress={() => openChannel(f)} testID={`fav-open-${f.idx}`}>
                  <Text style={st.dim} numberOfLines={1}>{f.now ? fmt(s.now, { t: f.now }) : s.noInfo}</Text>
                  {f.next ? <Text style={st.dim} numberOfLines={1}>{fmt(s.next, { t: f.next })}</Text> : null}
                </FocusButton>
              </View>
            ))}
          </ScrollView>
        </> : null}
        {movies ? <RecentRow title={s.recentMovies} kind="movie" section={movies} source={source} nav={nav} /> : null}
        {series ? <RecentRow title={s.recentSeries} kind="series" section={series} source={source} nav={nav} /> : null}
      </ScrollView>
    </View>
  );
}

function RecentRow({ title, kind, section, source, nav }:
  { title: string; kind: Extract<MediaKind, 'movie' | 'series'>; section: SectionView; source: SourceId; nav: ScreenProps['nav'] }): ReactElement | null {
  const { playback, target, locale } = useServices();
  const store: GridStore = useMemo(() => createGridStore(), []);
  useEffect(() => () => store.dispose(), [store]);
  const view = useMemo(() => gridView(section, ALL, 'added').subarray(0, ROW_LIMIT), [section]);
  const verdictRev = useVerdictRev(playback);
  const ctx = useMemo<CellContext>(() => ({
    section, store, cell: cellSize(target.deviceClass), deviceClass: target.deviceClass, strings: gridStrings[locale], prefix: `home-${kind}`,
    canPlay: (i) => playback.canPlay(hotRow(source, kind, section, i)),
    open: (i) => nav.push('detail', { kind, idx: i }),
    focus: (pos) => store.move(pos),
  }), [section, store, target.deviceClass, locale, kind, playback, source, nav, verdictRev]);
  if (!view.length) return null;
  return (
    <>
      <Text style={st.h2} accessibilityRole="header">{title}</Text>
      <ScrollView horizontal testID={`home-recent-${kind}`}>
        {Array.from(view, (idx, pos) => <PosterCell key={idx} idx={idx} pos={pos} ctx={ctx} />)}
      </ScrollView>
    </>
  );
}
