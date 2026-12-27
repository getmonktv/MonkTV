// What the title page decides without drawing: the media box, when a trailer may play, the episode Play points at,
// the time left, and the sources panel's groups. Pure, so it is tested without a renderer.
import type { Season, Title } from '@monktv/catalog';
import type { Format, Support } from '@monktv/player/types';
import type { Candidate, FindResult, Source, SourceErrorReason } from '@monktv/sources';
import type { EpisodeRef } from '../../play/controller';
import { hiderOf, playOrder, type QualityFilter } from '../../play/pick';
import type { Frame } from '../../shell/screen';
import { goesOn, type LastUsed, type UserEntry } from '../../state/user';
import type { Ui } from '../../ui';

/** The page rests this long before the muted preview starts by itself. */
export const REST_MS = 2000;

/** The media box (backdrop, the muted preview) on screen when the page is not scrolled. Phones: full width from the
 *  top edge, under the status bar, 16:9 below it, at most two fifths of a screen on its side (the name and Play
 *  show under it). Wide screens: 16:9, 60 % of the screen's box, less where the text on its left (`column`) would be too
 *  narrow, top-right and flush. */
export interface HeroBox {
  left: number;
  width: number;
  height: number;
  column: number;
}
export function heroBox(u: Ui, frame: Frame): HeroBox {
  if (u.stacked) {
    return {
      left: 0,
      width: u.width,
      height: frame.top + Math.round(Math.min((u.width * 9) / 16, u.width > u.height ? u.height * 0.4 : Infinity)),
      column: u.width - 2 * u.gutter,
    };
  }
  const area = u.width - frame.rail;
  // Never under the 200 px of height YouTube asks of an embedded player.
  const width = Math.round(Math.max((200 * 16) / 9, Math.min(area * 0.6, area - u.gutter - u.px(48 + 600))));
  const left = u.width - frame.rail - width;
  return { left, width, height: Math.round((width * 9) / 16), column: left - u.gutter - u.px(48) };
}

/** Where the text beside the media box may start on wide screens: under the back button, which a TV has not. */
export const headTop = (u: Ui, frame: Frame): number => frame.top + Math.max(u.px(48), u.tv ? 0 : 56);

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
}
export function autoplayAllowed(g: AutoplayGate): boolean {
  return trailerMayRun(g) && g.device && g.setting && g.ids > 0 && !g.played && g.motion;
}

/** A person's initials for the cast circle: the first letters of the first and last names. */
export function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '';
  return (w[0]!.charAt(0) + (w.length > 1 ? w[w.length - 1]!.charAt(0) : '')).toUpperCase();
}

/** What the primary action plays. `resume` when it continues where the user stopped. */
interface Target {
  ep?: EpisodeRef;
  /** The day `ep` comes out, as it was known when the one before it ended. */
  airDate?: string;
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

/** Movie: resume where the user stopped. Series: the episode Continue watching names (`goesOn`), also once taken off it
 *  or still to air; else the one only opened, the first when nothing was, and the first again after the last. `resumeAt`
 *  is user.resumeAt (the same thresholds Play uses). */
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
  const mine = Object.keys(entries)
    .filter((k) => k.indexOf(prefix) === 0)
    .map((k) => entries[k]!)
    .filter((e) => e.season !== undefined && e.episode !== undefined && (e.position !== undefined || e.watched));
  const refOf = (e: UserEntry): EpisodeRef => ({ season: e.season!, episode: e.episode! });
  // A watched episode that kept no next one (its lookup failed): by the seasons' sizes.
  const guess = (e: UserEntry): EpisodeRef | undefined => {
    const { season, episode } = refOf(e);
    const cur = seasons.find((s) => s.number === season);
    // A season the catalog does not know, or not yet: the next number.
    if (!cur || episode < cur.episodeCount) return { season, episode: episode + 1 };
    const later = season > 0 ? regular.find((s) => s.number > season) : undefined;
    return later && { season: later.number, episode: 1 };
  };
  const on = goesOn(title.id, mine, entries, guess);
  if (!on) {
    // Opened for less than what counts as progress.
    const last = mine.sort((a, b) => b.at - a.at)[0];
    return { ep: last ? refOf(last) : first };
  }
  if ('done' in on)
    return on.next
      ? { ep: { season: on.next.season, episode: on.next.episode }, airDate: on.next.airDate }
      : { ep: first };
  const at = resumeAt(on.going.key);
  return {
    ep: refOf(on.going),
    ...(at !== undefined ? { resume: { position: at, duration: on.going.duration } } : {}),
  };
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
  qualityFilters: readonly QualityFilter[],
): Panel {
  let pinned: Panel['pinned'];
  let answered = 0,
    found = 0,
    failed = 0,
    waiting = false;
  const hidden = hiderOf(qualityFilters);
  const supportOf = (c: Candidate): Support => (c.format ? support(c.format) : 'maybe');
  const groups = list.flatMap((source, index): Group[] => {
    const r = results[source.entry.id];
    if (!r) return [{ source, index, state: 'pending', items: [], total: 0 }];
    answered++;
    // A source with nothing to ask for this title is not listed.
    if ('unasked' in r) return [];
    if ('error' in r) {
      failed++;
      if (r.error.reason === 'not-ready') waiting = true;
      return [{ source, index, state: 'error', error: r.error.reason, items: [], total: 0 }];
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
      if (!pinned && pin && pin.key === candidate.key) pinned = { source, index, item: shown };
      else items.push(shown);
    }
    found += ordered.length;
    return [{ source, index, state: 'done', items, total: ordered.length }];
  });
  return { pinned, groups, answered, found, failed, waiting };
}
