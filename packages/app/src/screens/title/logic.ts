// What the title page decides without drawing: the media box, when a trailer may play, the episode Play points at,
// the time left, and the sources panel's groups. Pure, so it is tested without a renderer.
import type { Season, Title } from '@monktv/catalog';
import type { Format, Support } from '@monktv/player/types';
import type { Candidate, FindResult, Source, SourceErrorReason } from '@monktv/sources';
import { hiderOf, playOrder, withinLimits, type PickPrefs } from '../../play/pick';
import type { Frame } from '../../shell/screen';
import type { LastUsed, UserEntry } from '../../state/user';
import type { Ui } from '../../ui';

/** The page rests this long before the muted preview starts by itself. */
export const REST_MS = 2000;

/** The media box (backdrop, the muted preview) on screen when the page is not scrolled. Phones: full width from the
 *  top edge, under the status bar, 16:9 below it. Wide screens: 16:9, 60 % of the screen's box, top-right and flush;
 *  `column` is the text's width on its left. */
export interface HeroBox {
  left: number;
  top: number;
  width: number;
  height: number;
  column: number;
}
export function heroBox(u: Ui, frame: Frame): HeroBox {
  if (u.stacked) {
    return {
      left: 0,
      top: 0,
      width: u.width,
      height: frame.top + Math.round((u.width * 9) / 16),
      column: u.width - 2 * u.gutter,
    };
  }
  const width = Math.round((u.width - frame.rail) * 0.6);
  const left = u.width - frame.rail - width;
  return { left, top: 0, width, height: Math.round((width * 9) / 16), column: left - u.gutter - u.px(48) };
}

/** What the muted preview in the media box needs to go on. */
interface TrailerGate {
  /** The page is the top entry (not the page an edge-swipe device keeps below). */
  top: boolean;
  /** A sheet or dialog is open. */
  overlay: boolean;
  /** At least half the box is inside the scroll view, and on keys the focus is in the actions. */
  inView: boolean;
  /** Something plays, opens or zaps. */
  busy: boolean;
}
export function trailerMayRun(g: TrailerGate): boolean {
  return g.top && !g.overlay && g.inView && !g.busy;
}

/** What it also needs to start (by itself, after REST_MS). */
interface AutoplayGate extends TrailerGate {
  /** The device shows trailers (the player's `trailers`). */
  device: boolean;
  /** Settings › Playback › Trailers. */
  setting: boolean;
  /** YouTube ids the title has. */
  ids: number;
  /** One already started for this title in this run. */
  played: boolean;
  /** Animations are on and the system does not ask for reduced motion. */
  motion: boolean;
  reduced: boolean;
}
export function autoplayAllowed(g: AutoplayGate): boolean {
  return trailerMayRun(g) && g.device && g.setting && g.ids > 0 && !g.played && g.motion && !g.reduced;
}

/** A person's initials for the cast circle: the first letters of the first and last names. */
export function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '';
  return (w[0]!.charAt(0) + (w.length > 1 ? w[w.length - 1]!.charAt(0) : '')).toUpperCase();
}

export interface EpisodeRef {
  season: number;
  episode: number;
}

/** What the primary action plays. `resume` when it continues where the user stopped. */
interface Target {
  ep?: EpisodeRef;
  resume?: { position: number; duration?: number };
}

/** Regular seasons in order, then the specials (season 0). Seasons without episodes are left out. */
export function orderedSeasons(seasons: readonly Season[] | undefined): Season[] {
  const list = (seasons ?? []).filter((s) => s.episodeCount > 0);
  return list
    .filter((s) => s.number > 0)
    .sort((a, b) => a.number - b.number)
    .concat(list.filter((s) => s.number === 0));
}

/**
 * Movie: resume where the user stopped. Series: the episode watched last, resumed when it is half done, else the one
 * after it; the first episode when nothing was watched. `resumeAt` is user.resumeAt (the same thresholds Play uses).
 */
export function targetOf(
  title: Pick<Title, 'id' | 'type'>,
  seasons: readonly Season[],
  entries: Readonly<Record<string, UserEntry>>,
  resumeAt: (key: string) => number | undefined,
): Target {
  if (title.type === 'movie') {
    const at = resumeAt(title.id);
    return at !== undefined ? { resume: { position: at, duration: entries[title.id]?.duration } } : {};
  }
  const regular = seasons.filter((s) => s.number > 0);
  const first: EpisodeRef = { season: regular[0]?.number ?? seasons[0]?.number ?? 1, episode: 1 };
  const prefix = `${title.id}:`;
  let latest: UserEntry | undefined;
  for (const k of Object.keys(entries)) {
    const e = entries[k]!;
    if (k.indexOf(prefix) !== 0 || e.season === undefined || e.episode === undefined) continue;
    if (e.position === undefined && !e.watched) continue;
    if (!latest || e.at > latest.at) latest = e;
  }
  if (!latest) return { ep: first };
  const ep: EpisodeRef = { season: latest.season!, episode: latest.episode! };
  const at = resumeAt(latest.key);
  if (at !== undefined) return { ep, resume: { position: at, duration: latest.duration } };
  if (!latest.watched) return { ep };
  const cur = seasons.find((s) => s.number === ep.season);
  if (cur && ep.episode < cur.episodeCount) return { ep: { season: ep.season, episode: ep.episode + 1 } };
  const later = regular.find((s) => s.number > ep.season);
  if (later) return { ep: { season: later.number, episode: 1 } };
  // Season unknown to the catalog: the next number; the last episode of the show: from the start again.
  return cur ? { ep: first } : { ep: { season: ep.season, episode: ep.episode + 1 } };
}

export interface Shown {
  candidate: Candidate;
  support: Support;
}

export interface Group {
  source: Source;
  /** Position of the source in the user's order (stable focus keys). */
  index: number;
  state: 'pending' | 'error' | 'done';
  error?: SourceErrorReason;
  /** In the order Play tries them (play/pick playOrder), those it cannot play last; the pinned one and those the quality
   *  filters hide are left out. */
  items: Shown[];
  /** Everything this source found and shows, the pinned one included. */
  total: number;
}

export interface Panel {
  /** The candidate used last time, when this search found it again. */
  pinned?: { source: Source; index: number; item: Shown };
  /** The candidate Play opens first, once every source before it answered: sure, playable, within the limits. */
  first?: Candidate;
  groups: Group[];
  answered: number;
  found: number;
  /** Sources that answered with an error: they did not search, so the title is never "not found" because of them. */
  failed: number;
  /** A source has not downloaded its lists yet ('not-ready'). */
  waiting: boolean;
}

/** Results grouped by source in the user's order, each in Play's order; the last used candidate is pinned on top and
 *  not repeated; what the quality filters hide is left out. */
export function panelOf(
  list: readonly Source[],
  results: Readonly<Record<string, FindResult>>,
  last: LastUsed | undefined,
  support: (f: Format) => Support,
  prefs: PickPrefs,
): Panel {
  let pinned: Panel['pinned'], first: Candidate | undefined;
  let answered = 0,
    found = 0,
    failed = 0,
    waiting = false,
    open = true;
  const hidden = hiderOf(prefs.qualityFilters);
  const supportOf = (c: Candidate): Support => (c.format ? support(c.format) : 'maybe');
  const groups = list.map((source, index): Group => {
    const r = results[source.entry.id];
    // Play waits for each source in turn: nothing after one still searching is sure to open first.
    if (!r) {
      open = false;
      return { source, index, state: 'pending', items: [], total: 0 };
    }
    answered++;
    if ('error' in r) {
      failed++;
      if (r.error.reason === 'not-ready') waiting = true;
      return { source, index, state: 'error', error: r.error.reason, items: [], total: 0 };
    }
    const pin = last && last.sourceId === source.entry.id ? last : undefined;
    const ordered = playOrder(
      r.candidates.filter((c) => !hidden(c)),
      pin,
      support,
    );
    const items: Shown[] = [];
    for (const candidate of ordered) {
      const shown = { candidate, support: supportOf(candidate) };
      if (open && !first && candidate.sure && shown.support !== 'no' && withinLimits(candidate, prefs))
        first = candidate;
      if (!pinned && pin && pin.key === candidate.key) pinned = { source, index, item: shown };
      else items.push(shown);
    }
    found += ordered.length;
    return { source, index, state: 'done', items, total: ordered.length };
  });
  return { pinned, first, groups, answered, found, failed, waiting };
}
