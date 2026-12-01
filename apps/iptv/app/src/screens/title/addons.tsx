// "Add-on" section of the title page: versions from the add-ons that the user installed. Without one that may be shown it
// is not there. Nothing is asked before a press (or, for films, the automatic search), and never before the user accepted
// what add-ons receive. Nothing plays by default. The rule of who may be asked and shown is in addons/runtime.ts.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { SkipReason, StreamIssue, StreamRequest } from '@monktv/stremio-addon';
import { savedAddons } from '../../addons/saved';
import { addonStrings, failureText } from '../../addons/strings';
import {
  ADDONS, type AddonRuntime, type AddonSearch, type AddonService, type AddonVersion, type AddonVersions, type ItemRef, type MetaRecord, type Nav,
} from '../../contracts';
import { useAccess } from '../../data/access';
import { shouldResume } from '../../data/item-key';
import { doesFocusableExist, getCurrentFocusKey, setFocus } from '../../focus';
import { useServices } from '../../services';
import { pageStyles } from '../../ui/page';
import { PillButton } from '../../ui/press';
import { color, themed, useUi } from '../../ui/theme';
import { strings as detailStrings } from '../../features/title/strings';
import { PREF, settingsBackendOf, type SettingsBackend } from '../../settings/prefs';
import { useLeave } from '../../hooks/leave';
import { clockOf, fmt } from '../../lib/text';
import { directKey, playDirect, type Kind, type PlayDirect } from '../../features/library/library';
import { strings } from './strings';

/** Version rows on the page at once (and the one with the focus). */
export const PAGE_ROWS = 40;
/** Up to this many seasons or episodes are buttons; more are chosen with − and +. */
const MAX_PILLS = 60;
const SEARCH = 'title-addons-search', ROW = 'title-addons-v-';
const RANK = { unknown: 0, maybe: 1, no: 2 } as const;

const styles = themed((u) => StyleSheet.create({
  list: { alignItems: 'flex-start', marginTop: u.stacked ? 8 : u.px(12) },
  off: {
    maxWidth: '100%', paddingHorizontal: u.stacked ? 18 : u.px(34), paddingVertical: u.stacked ? 8 : u.px(12), marginBottom: u.stacked ? 10 : u.px(16),
    borderRadius: u.radius.card, boxShadow: `inset 0 0 0 1px ${color.line}`,
  },
  offLabel: { ...u.type.title, color: color.text3 },
  text: { ...u.type.body, color: color.text, maxWidth: u.stacked ? '100%' : u.px(1100), marginBottom: u.stacked ? 10 : u.px(16) },
}));

export interface AddonTitle { imdb?: string; tmdb?: number }

function usePref(backend: SettingsBackend, key: string): unknown {
  return useSyncExternalStore(useCallback((cb: () => void) => backend.on((k) => { if (k === key) cb(); }), [backend, key]), () => backend.get<unknown>(key));
}

export function AddonSection({ kind, ids, name, record, nav }: { kind: Kind; ids: AddonTitle; name: string; record: Partial<MetaRecord> | undefined; nav: Nav }): ReactElement | null {
  const services = useServices();
  const { addons, locale } = services;
  const backend = settingsBackendOf(services);
  usePref(backend, PREF.addons);
  const unlocked = useAccess((a) => a.unlocked);
  const any = savedAddons(backend).some((a) => a.enabled && (!a.adult || unlocked));
  const [episode, setEpisode] = useState<PlayDirect['episode']>();
  const st = pageStyles(useUi(services.target.deviceClass));
  const s = strings[locale];
  const { imdb, tmdb } = ids;
  const { season, ep } = episode ?? firstEpisode(record);
  const request = useMemo((): StreamRequest => {
    const of = { ...(imdb ? { imdb } : {}), ...(tmdb ? { tmdb } : {}) };
    return kind === 'series' ? { ...of, type: 'series', season, episode: ep } : { ...of, type: 'movie' };
  }, [imdb, tmdb, kind, season, ep]);
  if (!addons || !any) return null;
  return (
    <View testID="title-addons">
      <Text style={st.h2} accessibilityRole="header">{s.addons}</Text>
      {!imdb && !tmdb ? <Text style={st.dim} testID="title-addons-no-id">{s.addonsNoId}</Text> : <>
        {kind === 'series' ? <EpisodePicker record={record} value={{ season, ep }} onChange={setEpisode} /> : null}
        {/* Keyed: another episode is another search. */}
        <Search key={JSON.stringify(request)} addons={addons} request={request} name={name} nav={nav}
          item={{ source: ADDONS, kind, rid: imdb ?? `tmdb-${tmdb}` }} {...(kind === 'series' ? { episode: { season, ep } } : {})} />
      </>}
    </View>
  );
}

// ── Season and episode ───────────────────────────────────────────────────────

/** Season → its episodes, in order; the specials (season 0) last. Undefined when the record lists none. */
function episodesOf(record: Partial<MetaRecord> | undefined): Map<number, number[]> | undefined {
  const all = new Map<number, Set<number>>();
  for (const x of record?.episodes ?? []) {
    const set = all.get(x.season);
    if (set) set.add(x.ep); else all.set(x.season, new Set([x.ep]));
  }
  if (!all.size) return undefined;
  const order = Array.from(all.keys()).sort((a, b) => (a || Infinity) - (b || Infinity));
  return new Map(order.map((n): [number, number[]] => [n, Array.from(all.get(n)!).sort((a, b) => a - b)]));
}
function firstEpisode(record: Partial<MetaRecord> | undefined): { season: number; ep: number } {
  const first = episodesOf(record)?.entries().next();
  return first && !first.done ? { season: first.value[0], ep: first.value[1][0]! } : { season: 1, ep: 1 };
}

type Episode = NonNullable<PlayDirect['episode']>;
function EpisodePicker({ record, value, onChange }: { record: Partial<MetaRecord> | undefined; value: Episode; onChange(v: Episode): void }): ReactElement {
  const { target, locale } = useServices();
  const st = pageStyles(useUi(target.deviceClass));
  const s = strings[locale];
  const known = useMemo(() => episodesOf(record), [record]);
  const seasons = known ? Array.from(known.keys()) : record?.seasons ? Array.from({ length: Math.min(record.seasons, 500) }, (_, i) => i + 1) : undefined;
  const title = record?.episodes?.find((x) => x.season === value.season && x.ep === value.ep)?.title;
  return (
    <View testID="title-addons-episode">
      <NumberChoice id="title-addons-season" label={s.season} value={value.season} values={seasons} onChange={(n) => onChange({ season: n, ep: known?.get(n)?.[0] ?? 1 })} />
      <NumberChoice id="title-addons-ep" label={s.episode} value={value.ep} values={known?.get(value.season)} onChange={(n) => onChange({ season: value.season, ep: n })} />
      <Text style={[st.dim, { marginBottom: 12 }]} testID="title-addons-chosen">{`${fmt(s.chosenEpisode, { s: value.season, e: value.ep })}${title ? ` · ${title}` : ''}`}</Text>
    </View>
  );
}

/** Buttons for a short known list, else − and + (within the list when it is known, else from 1 up). */
function NumberChoice({ id, label, value, values, onChange }: { id: string; label: string; value: number; values: readonly number[] | undefined; onChange(n: number): void }): ReactElement {
  const { target } = useServices();
  const st = pageStyles(useUi(target.deviceClass));
  const step = (by: number): void => {
    const next = values ? values[Math.max(0, Math.min(values.length - 1, values.indexOf(value) + by))] : Math.max(1, Math.min(9999, value + by));
    if (next !== undefined && next !== value) onChange(next);
  };
  return (
    <View style={st.row} testID={id}>
      <Text style={[st.dim, { marginRight: 16, marginBottom: 12 }]}>{`${label} ${value}`}</Text>
      {values && values.length <= MAX_PILLS
        ? values.map((n) => <PillButton key={n} label={String(n)} active={n === value} onPress={() => { if (n !== value) onChange(n); }} testID={`${id}-${n}`} />)
        : [-10, -1, 1, 10].map((by) => <PillButton key={by} label={by > 0 ? `+${by}` : `−${-by}`} onPress={() => step(by)} testID={`${id}-step${by}`} />)}
    </View>
  );
}

// ── The search and its versions ──────────────────────────────────────────────

interface Row { v: AddonVersion; from: AddonVersions }
/** By verdict, then in the order of the add-ons and of their answers. */
function sorted(results: readonly AddonVersions[]): Row[] {
  const rows: (Row & { n: number })[] = [];
  for (const from of results) for (const v of from.versions) rows.push({ v, from, n: rows.length });
  return rows.sort((a, b) => RANK[a.v.verdict.verdict] - RANK[b.v.verdict.verdict] || a.n - b.n); // Chromium 68's sort is not stable
}

function Search({ addons, request, name, nav, item, episode }: { addons: AddonService; request: StreamRequest; name: string; nav: Nav; item: ItemRef; episode?: Episode }): ReactElement {
  const services = useServices();
  const { data, playback, target, locale } = services;
  const backend = settingsBackendOf(services);
  const s = strings[locale], d = detailStrings[locale];
  const u = useUi(target.deviceClass);
  const st = pageStyles(u), own = styles(u);
  useAccess((x) => x.unlocked);                          // what may be shown changes with it
  const accepted = usePref(backend, PREF.addonsAccepted) === true;
  const [open, setOpen] = useState<{ runtime: AddonRuntime; search: AddonSearch } | undefined>();
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [, changed] = useState(0);
  // A press before the runtime is here asks as soon as it is.
  const wanted = useRef(false);
  useEffect(() => {
    const end = new AbortController();
    addons.load().then((runtime) => {
      if (end.signal.aborted) return;
      const search = runtime.search(request, { signal: end.signal, onChange: () => changed((n) => n + 1) });
      setOpen({ runtime, search });
      const auto = request.type === 'movie' && backend.get(PREF.addonsAuto) === true;
      if ((wanted.current || auto) && backend.get(PREF.addonsAccepted) === true) void search.ask();
      wanted.current = false;
    }, () => { if (!end.signal.aborted) { wanted.current = false; setFailed(true); } });
    return () => { end.abort(); };
  }, [addons, request, backend, tries]);

  const results = open ? open.search.results() : [];
  const asking = results.some((r) => r.status === 'loading');
  const rows = sorted(results);

  const [disclosure, setDisclosure] = useState(false);
  const go = (): void => {
    if (!open) {
      wanted.current = true;
      if (failed) { setFailed(false); setTries((n) => n + 1); }
    } else if (!asking) {
      const again = results.map((r) => r.addon.id);
      void open.search.ask();                            // those not asked yet
      for (const id of again) void open.search.refresh(id);
    }
  };
  const accept = (): void => { void backend.set(PREF.addonsAccepted, true); setDisclosure(false); go(); };

  // ── pages: the rows on the page, and the focused one wherever a new answer moved it ──
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_ROWS)), cur = Math.min(page, pages - 1);
  const focus = getCurrentFocusKey();
  const turned = useRef(false);
  const shown = rows.filter((r, i) => Math.floor(i / PAGE_ROWS) === cur || (!turned.current && ROW + r.v.key === focus));
  const turn = (to: number): void => { turned.current = true; setPage(to); };
  useEffect(() => {
    if (turned.current) {
      turned.current = false;
      const first = rows.slice(cur * PAGE_ROWS, (cur + 1) * PAGE_ROWS).find((r) => r.v.verdict.verdict !== 'no');
      void setFocus(first ? ROW + first.v.key : SEARCH);
    } else if (focus && focus.indexOf('title-addons-') === 0 && !doesFocusableExist(focus)) {
      void setFocus(SEARCH);                             // a relock or another answer took the focused row away
    }
  });

  // ── starting ──
  const leave = useLeave();
  const progress = data.user.progress(directKey(item, episode));
  const canResume = shouldResume(progress, data.user.isWatched(directKey(item, episode)));
  const [over, setOver] = useState(false);
  const start = (r: Row): void => {
    const id = r.from.addon.id;
    if (!open || r.v.verdict.verdict === 'no' || !open.runtime.allowed(id)) return;
    const { runtime } = open;
    void playDirect({ data, playback }, nav, leave, {
      ref: item, name, link: runtime.source(r.v.stream, name), fromStart: canResume && over, allowed: () => runtime.allowed(id), ...(episode ? { episode } : {}),
    });
  };

  const left: Partial<Record<SkipReason, number>> = {};
  for (const r of results) for (const k of Object.keys(r.skipped) as SkipReason[]) left[k] = (left[k] ?? 0) + (r.skipped[k] ?? 0);
  const leftOut = (Object.keys(left) as SkipReason[]).map((k) => (left[k] === 1 ? s[`one_${k}`] : fmt(s[`skip_${k}`], { n: left[k] ?? 0 })));
  const issue = (i: StreamIssue): string => fmt(s[`issue_${i.code}`], { h: 'headers' in i ? i.headers.join(', ') : '' });
  const status = (r: AddonVersions): string => (r.status === 'loading' ? s.addonAsking
    : r.error ? `${failureText(r.error, locale)}${r.stale ? ` ${s.addonStale}` : ''}`
    : r.other ? s.addonOther
    : r.versions.length === 1 ? s.addonOne : fmt(s.addonCount, { n: r.versions.length }));
  const details = (r: Row): string[] => {
    const { description, filename, videoSize } = r.v.stream;
    const size = videoSize ? `${(videoSize / 1e9).toFixed(videoSize < 1e10 ? 2 : 1).replace('.', locale === 'it' ? ',' : '.')} GB` : '';
    return [description ?? filename ?? '', [r.from.addon.name, size].filter(Boolean).join(' · ')].filter(Boolean);
  };
  const label = (r: Row): string => (r.v.stream.name ?? r.from.addon.name).replace(/\s*\n\s*/g, ' · ');

  return (
    <View>
      <View style={st.row}>
        <PillButton label={asking ? s.addonsAsking : results.length ? s.addonsAgain : s.addonsSearch} focusKey={SEARCH} testID={SEARCH}
          onPress={() => { if (accepted) go(); else setDisclosure(true); }} />
      </View>
      {disclosure && !accepted ? (
        <View testID="title-addons-disclosure">
          <Text style={own.text}>{addonStrings[locale].disclosure}</Text>
          <View style={st.row}>
            <PillButton label={s.addonsAccept} onPress={accept} focusKey="title-addons-accept" testID="title-addons-accept" />
            <PillButton label={s.addonsCancel} onPress={() => setDisclosure(false)} focusKey="title-addons-cancel" testID="title-addons-cancel" />
          </View>
        </View>
      ) : null}
      {failed ? <Text style={st.warn} testID="title-addons-failed">{s.addonsFailed}</Text> : null}
      {results.map((r) => (
        <Text key={r.addon.id} style={[r.error ? st.warn : st.dim, { marginBottom: 4 }]} testID={`title-addon-${r.addon.id}`}>{`${r.addon.name}: ${status(r)}`}</Text>
      ))}
      {leftOut.length ? <Text style={st.note} testID="title-addons-left-out">{fmt(s.leftOut, { list: leftOut.join('; ') })}</Text> : null}

      {canResume && rows.length ? (
        <View style={[st.row, { marginTop: 12 }]}>
          <PillButton label={fmt(d.resumeFrom, { t: clockOf(progress!.pos) })} active={!over} onPress={() => setOver(false)} testID="title-addons-resume" />
          <PillButton label={d.startOver} active={over} onPress={() => setOver(true)} testID="title-addons-start-over" />
        </View>
      ) : null}
      <View style={own.list} testID="title-addons-versions">
        {shown.map((r) => (r.v.verdict.verdict === 'no' ? (
          <View key={r.v.key} style={own.off} testID={`title-addons-off-${r.v.key}`}>
            <Text style={own.offLabel}>{label(r)}</Text>
            {details(r).map((t, i) => <Text key={i} style={st.note} numberOfLines={4}>{t}</Text>)}
            <Text style={st.warn}>{issue(r.v.verdict.issues[0]!)}</Text>
          </View>
        ) : (
          <PillButton key={r.v.key} label={label(r)} onPress={() => start(r)} focusKey={ROW + r.v.key} testID={ROW + r.v.key}>
            {(focused: boolean) => <>
              {details(r).map((t, i) => <Text key={i} style={[st.note, focused ? st.lineFocused : null]} numberOfLines={4}>{t}</Text>)}
              {r.v.verdict.issues.map((i) => <Text key={i.code} style={[st.warn, focused ? st.warnFocused : null]}>{issue(i)}</Text>)}
            </>}
          </PillButton>
        )))}
      </View>
      {pages > 1 ? (
        <View style={st.row}>
          {cur > 0 ? <PillButton label={s.showPrevious} onPress={() => turn(cur - 1)} focusKey="title-addons-previous" testID="title-addons-previous" /> : null}
          {cur < pages - 1 ? <PillButton label={fmt(s.showMore, { n: rows.length - (cur + 1) * PAGE_ROWS })} onPress={() => turn(cur + 1)} focusKey="title-addons-more" testID="title-addons-more" /> : null}
        </View>
      ) : null}
    </View>
  );
}
