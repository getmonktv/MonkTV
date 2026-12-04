// The system launcher's own Continue watching row (Android TV's Watch Next), where the device has one: the cards of
// Home's row, kept in step with it. Opening a card shows its title page (shell/App.tsx): nothing plays from the
// launcher until the user picks Play.
import type { Title } from '@monktv/catalog';
import type { Launcher, LauncherItem } from '@monktv/platform/types';
import type { Nav } from '../nav';
import type { ContinueEntry, UserStore } from './user';

const minute = (ms: number): number => Math.floor(ms / 60000) * 60000;

/** Home's Continue watching row as launcher cards. Positions and times are in whole minutes: a playing title changes
 *  its card once a minute, not at every progress tick. */
export function launcherItems(cont: readonly ContinueEntry[]): LauncherItem[] {
  const out: LauncherItem[] = [];
  for (const e of cont) {
    const t = e.title;
    if (!t) continue;
    const ep = e.season !== undefined && e.episode !== undefined;
    const item: LauncherItem = {
      id: t.id,
      kind: ep ? 'episode' : 'movie',
      next: !!e.upNext,
      title: t.name,
      at: minute(e.at),
    };
    if (t.overview) item.description = t.overview;
    if (ep) {
      item.season = e.season;
      item.episode = e.episode;
    }
    if (t.backdrop) item.backdrop = t.backdrop;
    if (t.poster) item.poster = t.poster;
    if (!e.upNext && e.position && e.duration) {
      item.position = minute(e.position * 1000) / 1000;
      item.duration = Math.round(e.duration);
    }
    out.push(item);
  }
  return out;
}

/** Publishes the row once the user data is loaded, then after each change of the cards (`ms` after the last one), and
 *  at once when the app is hidden (the user is going to the launcher). Returns a stop. */
export function syncLauncher(
  user: UserStore,
  launcher: Launcher,
  onVisibility: (h: (visible: boolean) => void) => () => void,
  ms = 3000,
): () => void {
  let sent: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const publish = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const items = launcherItems(user.continueWatching());
    const text = JSON.stringify(items);
    if (text === sent) return;
    sent = text;
    // Refused: the same cards are sent again at the next change or hide.
    launcher.publish(items).catch(() => {
      if (sent === text) sent = undefined;
    });
  };
  publish();
  const unsubscribe = user.subscribe(() => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(publish, ms);
  });
  const unwatch = onVisibility((v) => {
    if (!v) publish();
  });
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    unsubscribe();
    unwatch();
  };
}

/** A card opened from the launcher: its title page on Home's stack, where Play or Resume is the user's choice. What
 *  was shown is left: the player stops (its last progress saved) and leaves every section's stack, so no section brings
 *  back a player with nothing playing. */
export function openFromLauncher(
  id: string,
  d: { nav: Nav; user: UserStore; stop: () => void; opened: (t: Title) => void },
): void {
  d.stop();
  d.nav.drop('player');
  const entries = d.user.getState().entries;
  const known = Object.keys(entries)
    .map((k) => entries[k]!.title)
    .find((t) => t?.id === id);
  if (known) d.opened(known);
  d.nav.reset('home');
  d.nav.push('title', { id });
}
