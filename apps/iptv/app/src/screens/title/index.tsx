// Title page of the public catalogue: what a movie or series is comes from the content service, what can play it from the
// library. Opening it reads local data and public metadata only. A stream starts from Play (a sure movie match). A series
// opens its library page, which then asks the provider for the episodes; so does a possible match the user chose, which
// is never the default. While public content is locked the page is only the PIN.
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Text, View } from 'react-native';
import { imageUrl } from '@monktv/meta-core';
import { useServices } from '../../services';
import { usePublicAccess } from '../../content/public';
import type { ContentCard, ContentService, MetaId, MetaRecord, ScreenProps } from '../../contracts';
import { CinemaPage, pageStyles } from '../../ui/page';
import { PillButton, focusIfLost } from '../../ui/press';
import { useUi } from '../../ui/theme';
import { PinPrompt } from '../../features/access/PinPrompt';
import { strings as detailStrings } from '../../features/title/strings';
import { useUserTick, useVerdictRev } from '../../hooks/feeds';
import { useLeave } from '../../hooks/leave';
import { fmt } from '../../lib/text';
import { ResumeButtons } from '../../features/title/actions';
import { AddonSection, type AddonTitle } from './addons';
import { defaultVersion, detailParams, loadVersions, playItem, queryOf, stillAllowed, useLibraryRev, useLockKey, type Kind, type LibraryVersion } from '../../features/library/library';
import { strings } from './strings';

const PAGE = 'title-page';
type Library = { state: 'loading' | 'failed' } | { state: 'ready'; versions: LibraryVersion[]; /** The lock it was asked under. */ lock: string };
const LOADING: Library = { state: 'loading' };
const noop = (): void => undefined;

export function Screen({ params, nav }: ScreenProps): ReactElement {
  const services = useServices();
  const access = usePublicAccess(services);
  const st = pageStyles(useUi(services.target.deviceClass));
  const s = strings[services.locale];
  const id = String(params?.id ?? '') as MetaId;
  useEffect(() => { if (access.locked) focusIfLost('title-pin'); }, [access.locked]);
  if (access.locked) {
    return (
      <View testID="screen-title" style={[st.root, st.body]}>
        <Text style={st.message}>{s.locked}</Text>
        <PinPrompt testID="title-pin" onUnlocked={noop} />
      </View>
    );
  }
  // Its own component: locking drops everything it knows, and the answers it waits for.
  return <TitlePage key={access.content ? 'open' : 'off'} id={id} series={params?.kind === 'series'} content={access.content} nav={nav} />;
}

function TitlePage({ id, series, content, nav }: { id: MetaId; series: boolean; content: ContentService | undefined; nav: ScreenProps['nav'] }): ReactElement {
  const { data, playback, target, locale } = useServices();
  const s = strings[locale];
  const st = pageStyles(useUi(target.deviceClass));
  useUserTick(data.user);
  useVerdictRev(playback);
  const libraryRev = useLibraryRev(data);
  const lock = useLockKey(data);

  // The card a list or search already showed is the first paint; the full record follows.
  const [card] = useState<ContentCard | undefined>(() => content?.card(id));
  const [loaded, setLoaded] = useState<{ record?: Partial<MetaRecord> } | undefined>(() => (content ? undefined : {}));
  useEffect(() => {
    if (!content) return;
    let live = true;
    content.title(id).then((record) => { if (live) setLoaded(record ? { record } : {}); }, () => { if (live) setLoaded({}); });
    return () => { live = false; };
  }, [content, id]);

  // An IMDb id does not say what it is: the card does, or the screen that opened the page.
  const kind: Kind = card?.kind ?? (series || id.indexOf('tmdb:tv:') === 0 ? 'series' : 'movie');
  const [answer, setLibrary] = useState<Library>(LOADING);
  const library = answer.state === 'ready' && !stillAllowed(answer.lock, lock) ? LOADING : answer;
  useEffect(() => {
    if (!loaded) return;
    const q = queryOf(card, loaded.record, kind);
    if (!q) { setLibrary({ state: 'ready', versions: [], lock }); return; }
    let live = true;
    (async () => {
      const [matches] = await data.matchTitles([q], { deep: true, ...(lock === 'open' ? { unlocked: true } : {}) });
      if (!live) return;
      const versions = await loadVersions(data, matches ?? [], kind);
      if (live) setLibrary({ state: 'ready', versions, lock });
    })().catch(() => { if (live) setLibrary((l) => (l.state === 'ready' && stillAllowed(l.lock, lock) ? l : { state: 'failed' })); });
    return () => { live = false; };
  }, [data, card, kind, loaded, libraryRev, lock]);

  const [picked, setPicked] = useState<string | undefined>();
  const leave = useLeave();
  const start = useCallback((v: LibraryVersion, fromStart: boolean) => {
    void playItem({ data, playback }, nav, leave, { row: v.row, idx: v.match.idx, fromStart });
  }, [data, playback, nav, leave]);
  const openLibrary = (v: LibraryVersion): void => nav.push('detail', detailParams(data, kind, v.row.ref.source, v.match.idx));

  const settled = library.state !== 'loading';
  useEffect(() => { if (settled) focusIfLost(PAGE, PAGE); }, [settled]);
  // Add-ons come after the library's buttons, which get the first focus, and then stay: mounted again after a relock,
  // they would search by themselves (PREF.addonsAuto).
  const addonsReady = useRef(false);
  if (settled && loaded) addonsReady.current = true;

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
  const year = record?.year ?? card?.year, minutes = kind === 'movie' ? record?.runtimeMin : undefined;
  const seasons = kind === 'series' ? seasonsOf(record) : 0;
  const info = [
    ...(year ? [String(year)] : []),
    ...(record?.genres?.length ? [record.genres.slice(0, 3).join(' / ')] : []),
    ...(seasons ? [seasons === 1 ? s.oneSeason : fmt(s.seasons, { n: seasons })] : []),
    ...(minutes ? [minutes >= 60 ? fmt(s.hours, { h: Math.floor(minutes / 60), m: minutes % 60 }) : fmt(s.minutes, { m: minutes })] : []),
  ];
  const credits = [
    ...(record?.director?.length ? [fmt(kind === 'series' && record.id?.indexOf('tmdb:') === 0 ? s.creator : s.director, { t: record.director.join(', ') })] : []),
    ...(record?.cast?.length ? [fmt(s.cast, { t: record.cast.slice(0, 5).map((c) => c.name).join(', ') })] : []),
  ];
  const backdrop = record?.backdrop ?? card?.backdrop, poster = record?.poster ?? card?.poster;
  const notice = content?.attribution();

  const versions = library.state === 'ready' ? library.versions : [];
  const sure = versions.filter((v) => v.match.sure), possible = versions.filter((v) => !v.match.sure);
  const active = data.activeSource();
  // Opening a series plays nothing, so any sure one will do.
  const chosen = sure.find((v) => v.key === picked)
    ?? (kind === 'series' ? sure.find((v) => v.row.ref.source === active) ?? sure[0] : defaultVersion(sure, playback, data.user, active));
  const sources = data.sources();
  const sourceName = (v: LibraryVersion): string | undefined => (sources.length > 1 || kind === 'series' ? sources.find((x) => x.id === v.row.ref.source)?.label : undefined);
  const notes = (v: LibraryVersion) => (focused: boolean): ReactElement => (
    <>
      {sourceName(v) ? <Text style={[st.note, focused ? st.lineFocused : null]} numberOfLines={1}>{sourceName(v)}</Text> : null}
      {kind === 'movie' && playback.canPlay(v.row) === 'no'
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
      {chosen && kind === 'series'
        ? <View style={st.row}><PillButton primary label={s.episodes} onPress={() => openLibrary(chosen)} testID="title-episodes" /></View>
        : chosen
        ? <ResumeButtons progress={data.user.progress(chosen.key)} watched={data.user.isWatched(chosen.key)} testPrefix="title"
            onPlay={(fromStart) => start(chosen, fromStart)} />
        : sure.length ? <Text style={st.warn} testID="title-none-supported">{s.noneSupported}</Text> : null}
      {sure.length > 1 || (sure.length && sure[0] !== chosen) || (kind === 'movie' && sure[0] && playback.canPlay(sure[0].row) === 'no') ? <>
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
        <Text style={[st.dim, { marginBottom: 12 }]}>{kind === 'series' ? s.possibleSeriesHint : s.possibleHint}</Text>
        <View style={st.row} testID="title-possible">
          {possible.map((v) => (
            <PillButton key={v.key} label={v.row.name} testID={`title-possible-${v.row.ref.source}-${v.match.idx}`} onPress={() => openLibrary(v)}>
              {notes(v)}
            </PillButton>
          ))}
        </View>
      </> : null}
      {addonsReady.current ? <AddonSection kind={kind} name={title} record={record} nav={nav} ids={idsOf(id, record, card)} /> : null}
      {notice ? <Text style={st.attribution} testID="title-attribution">{notice}</Text> : null}
    </CinemaPage>
  );
}

function idsOf(id: MetaId, record: Partial<MetaRecord> | undefined, card: ContentCard | undefined): AddonTitle {
  const imdb = record?.imdb ?? card?.imdb ?? /^imdb:(tt\d+)$/.exec(id)?.[1], tmdb = record?.tmdb ?? card?.tmdb ?? Number(/^tmdb:\w+:(\d+)$/.exec(id)?.[1]);
  return { ...(imdb ? { imdb } : {}), ...(tmdb ? { tmdb } : {}) };
}

/** The provider's number, else the seasons of its episodes (0 = the specials). */
function seasonsOf(r: Partial<MetaRecord> | undefined): number {
  return r?.seasons ?? new Set((r?.episodes ?? []).map((e) => e.season).filter((n) => n > 0)).size;
}
