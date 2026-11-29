// Title page of the public catalogue: what a movie is comes from the content service, what can play it from the library.
// Opening it reads local data and public metadata only. A stream starts from Play (a sure match) or from the confirmation
// of a possible match the user chose; a possible match is never the default and never plays on its first press.
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { Text, View } from 'react-native';
import { imageUrl } from '@tuo/meta-core';
import { useServices } from '../../services';
import { setFocus } from '../../focus';
import type { ContentCard, MetaId, MetaRecord, RowView, ScreenProps } from '../../contracts';
import { CinemaPage, pageStyles } from '../../ui/page';
import { PillButton, focusIfLost } from '../../ui/press';
import { useUi } from '../../ui/theme';
import { strings as detailStrings } from '../detail/strings';
import { useUserTick, useVerdictRev } from '../movies/hooks';
import { useStartPlay } from '../start-play';
import { fmt } from '../text';
import { ResumeButtons } from './actions';
import { defaultVersion, loadVersions, playItem, queryOf, useLibraryRev, type LibraryVersion } from './library';
import { strings } from './strings';

const PAGE = 'title-page';
type Library = { state: 'loading' | 'failed' } | { state: 'ready'; versions: LibraryVersion[] };

export function Screen({ params, nav }: ScreenProps): ReactElement {
  const { data, playback, target, locale, content } = useServices();
  const s = strings[locale];
  const st = pageStyles(useUi(target.deviceClass));
  const id = String(params?.id ?? '') as MetaId;
  useUserTick(data.user);
  useVerdictRev(playback);
  const libraryRev = useLibraryRev(data);

  // The card a list or search already showed is the first paint; the full record follows.
  const [card] = useState<ContentCard | undefined>(() => content?.card(id));
  const [loaded, setLoaded] = useState<{ record?: Partial<MetaRecord> } | undefined>(() => (content ? undefined : {}));
  useEffect(() => {
    if (!content) return;
    let live = true;
    content.title(id).then((record) => { if (live) setLoaded(record ? { record } : {}); }, () => { if (live) setLoaded({}); });
    return () => { live = false; };
  }, [content, id]);

  const [library, setLibrary] = useState<Library>({ state: 'loading' });
  useEffect(() => {
    if (!loaded) return;
    const q = card?.kind === 'series' ? undefined : queryOf(card, loaded.record);
    if (!q) { setLibrary({ state: 'ready', versions: [] }); return; }
    let live = true;
    (async () => {
      const [matches] = await data.matchTitles([q], { deep: true });
      if (!live) return;
      const versions = await loadVersions(data, matches ?? []);
      if (live) setLibrary({ state: 'ready', versions });
    })().catch(() => { if (live) setLibrary((l) => (l.state === 'ready' ? l : { state: 'failed' })); });
    return () => { live = false; };
  }, [data, card, loaded, libraryRev]);

  const [picked, setPicked] = useState<string | undefined>();
  const [asking, setAsking] = useState<string | undefined>();
  const startPlay = useStartPlay(playback);
  const start = useCallback((row: RowView, fromStart: boolean) => {
    void startPlay((press) => playItem(press, data, nav, { row, fromStart }));
  }, [startPlay, data, nav]);

  const settled = library.state !== 'loading';
  useEffect(() => { if (settled) focusIfLost(PAGE, PAGE); }, [settled]);
  useEffect(() => { if (asking) void setFocus('title-possible-confirm'); }, [asking]);

  const record = loaded?.record;
  const title = record?.title ?? card?.title;
  if (!title) {
    return (
      <View testID="screen-title" style={[st.root, st.body]}>
        <Text style={st.message} testID={loaded ? 'title-unavailable' : 'title-loading'}>{loaded ? s.unavailable : s.loading}</Text>
      </View>
    );
  }

  const dc = target.deviceClass;
  const year = record?.year ?? card?.year, minutes = record?.runtimeMin;
  const info = [
    ...(year ? [String(year)] : []),
    ...(record?.genres?.length ? [record.genres.slice(0, 3).join(' / ')] : []),
    ...(minutes ? [minutes >= 60 ? fmt(s.hours, { h: Math.floor(minutes / 60), m: minutes % 60 }) : fmt(s.minutes, { m: minutes })] : []),
  ];
  const credits = [
    ...(record?.director?.length ? [fmt(s.director, { t: record.director.join(', ') })] : []),
    ...(record?.cast?.length ? [fmt(s.cast, { t: record.cast.slice(0, 5).map((c) => c.name).join(', ') })] : []),
  ];
  const backdrop = record?.backdrop ?? card?.backdrop, poster = record?.poster ?? card?.poster;
  const notice = content?.attribution();

  const versions = library.state === 'ready' ? library.versions : [];
  const sure = versions.filter((v) => v.match.sure), possible = versions.filter((v) => !v.match.sure);
  const active = data.activeSource();
  const chosen = sure.find((v) => v.key === picked) ?? defaultVersion(sure, playback, data.user, active);
  const asked = possible.find((v) => v.key === asking);
  const sources = data.sources();
  const sourceName = (v: LibraryVersion): string | undefined => (sources.length > 1 ? sources.find((x) => x.id === v.row.ref.source)?.label : undefined);
  const notes = (v: LibraryVersion) => (focused: boolean): ReactElement => (
    <>
      {sourceName(v) ? <Text style={[st.note, focused ? st.lineFocused : null]} numberOfLines={1}>{sourceName(v)}</Text> : null}
      {playback.canPlay(v.row) === 'no'
        ? <Text style={[st.warn, focused ? st.warnFocused : null]} testID={`title-unsupported-${v.row.ref.source}-${v.match.idx}`}>{detailStrings[locale].notPlayable}</Text> : null}
    </>
  );

  return (
    <CinemaPage testID="screen-title" focusKey={PAGE} id="title" title={title} info={info} credits={credits}
      logo={record?.logo ? imageUrl(record.logo, 'logo', dc) : undefined}
      backdrop={backdrop ? imageUrl(backdrop, 'backdrop', dc) : undefined} poster={poster ? imageUrl(poster, 'poster-focused', dc) : undefined}
      rating={record?.ratings?.imdb ?? record?.ratings?.tmdb ?? card?.rating} overview={record?.overview ?? card?.overview}>
      {loaded && !record ? <Text style={st.note} testID="title-partial">{s.partial}</Text> : null}
      {library.state === 'loading' ? <Text style={st.dim} testID="title-matching">{s.matching}</Text> : null}
      {library.state === 'failed' ? <Text style={st.dim} testID="title-match-failed">{s.matchFailed}</Text> : null}

      {sure.length ? <Text style={[st.dim, { marginBottom: 12 }]} testID="title-in-library">{s.inLibrary}</Text> : null}
      {chosen
        ? <ResumeButtons progress={data.user.progress(chosen.key)} watched={data.user.isWatched(chosen.key)} testPrefix="title"
            onPlay={(fromStart) => start(chosen.row, fromStart)} />
        : sure.length ? <Text style={st.warn} testID="title-none-supported">{s.noneSupported}</Text> : null}
      {sure.length > 1 || (sure.length && sure[0] !== chosen) || (sure[0] && playback.canPlay(sure[0].row) === 'no') ? <>
        <Text style={st.h2} accessibilityRole="header">{s.versions}</Text>
        <View style={st.row} testID="title-versions">
          {sure.map((v) => (
            <PillButton key={v.key} label={v.label} active={v === chosen} onPress={() => setPicked(v.key)}
              testID={`title-version-${v.row.ref.source}-${v.match.idx}`}>{notes(v)}</PillButton>
          ))}
        </View>
      </> : null}

      {library.state === 'ready' && !versions.length ? <Text style={st.message} testID="title-none">{s.none}</Text> : null}
      {settled && !sure.length
        ? <View style={st.row}><PillButton label={s.searchLibrary} onPress={() => nav.push('search', { q: title })} testID="title-search" /></View> : null}

      {possible.length ? <>
        <Text style={st.h2} accessibilityRole="header">{s.possible}</Text>
        <Text style={[st.dim, { marginBottom: 12 }]}>{s.possibleHint}</Text>
        <View style={st.row} testID="title-possible">
          {possible.map((v) => (
            <PillButton key={v.key} label={v.row.name} active={v === asked} testID={`title-possible-${v.row.ref.source}-${v.match.idx}`}
              // Detail shows the active source; a movie of another one is confirmed here.
              onPress={() => { if (v.row.ref.source === active) nav.push('detail', { kind: 'movie', idx: v.match.idx }); else setAsking(v.key); }}>
              {notes(v)}
            </PillButton>
          ))}
        </View>
        {asked ? <View testID="title-possible-prompt">
          <Text style={[st.warn, { marginBottom: 12 }]}>{fmt(s.confirmHint, { t: asked.row.name })}</Text>
          <View style={st.row}>
            <PillButton label={s.confirm} focusKey="title-possible-confirm" testID="title-possible-confirm" onPress={() => start(asked.row, false)} />
            <PillButton label={s.cancel} testID="title-possible-cancel" onPress={() => { setAsking(undefined); void setFocus(PAGE); }} />
          </View>
        </View> : null}
      </> : null}
      {notice ? <Text style={st.attribution} testID="title-attribution">{notice}</Text> : null}
    </CinemaPage>
  );
}
