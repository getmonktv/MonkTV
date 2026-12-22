// Continue watching, wherever it shows (Home's row, the Library's section): one card per title in progress (the
// episode, the minutes left, the progress) and its held card's menu (CardMenu): from the start, More info (the title
// page, a series' on that episode's season), the Watchlist, watched, lists, and taking it off Continue watching. A tap
// plays it (the screen's `useStartTitle`).
import { useMemo, type ReactElement } from 'react';
import { episodeCode, formatRuntime, useStrings } from '../i18n';
import { minutesLeft, user, type ContinueEntry, type UserEntry } from '../state';
import type { CardItem } from '../ui';
import { CardMenu } from './CardMenu';

const strings = {
  en: { nextEpisode: 'Next episode', left: '{t} left' },
  it: { nextEpisode: 'Prossimo episodio', left: 'Mancano {t}' },
};

/** "S2 E5" for an episode. */
export const episodeLabel = (e: UserEntry): string | undefined =>
  e.season !== undefined && e.episode !== undefined ? episodeCode(e.season, e.episode) : undefined;

/** The cards of `cont`, in its order: the backdrop (`large`: the poster, the backdrop once opened), the logo, "S2 E5 ·
 *  23 min left" (a next episode: "Next episode") and the progress. */
export function useContinueCards(cont: readonly ContinueEntry[], large = false): CardItem[] {
  const t = useStrings(strings);
  return useMemo(
    () =>
      cont.map((e): CardItem => {
        const x = e.title!;
        const left = minutesLeft(e.position, e.duration);
        return {
          id: e.key,
          title: x.name,
          image: large ? (x.poster ?? x.backdrop) : (x.backdrop ?? x.poster),
          backdrop: large ? x.backdrop : undefined,
          mark: x.logo,
          sub:
            [episodeLabel(e), e.upNext ? t.nextEpisode : left ? t.left.replace('{t}', formatRuntime(left)) : undefined]
              .filter(Boolean)
              .join(' · ') || undefined,
          progress: e.duration && e.position ? e.position / e.duration : undefined,
        };
      }),
    [cont, t, large],
  );
}

/** A held Continue watching card's menu. `play(e, true)` plays it from the start (offered when it resumes), `open` opens
 *  its title page (a series' on the episode's season), `onRemove` runs just before it leaves Continue watching (the
 *  focus' next place). */
export function ContinueMenu({
  id,
  entry,
  play,
  open,
  onClose,
  onDone,
  onRemove,
}: {
  id: string;
  entry: ContinueEntry;
  play(e: ContinueEntry, fromStart: boolean): void;
  open(e: ContinueEntry): void;
  onClose(): void;
  onDone?(what: 'watchlist' | 'watched' | 'lists'): void;
  onRemove?(): void;
}): ReactElement {
  return (
    <CardMenu
      id={id}
      title={entry.title!}
      onClose={onClose}
      onDone={onDone}
      onStartOver={!entry.upNext && user.resumeAt(entry.key) !== undefined ? () => play(entry, true) : undefined}
      onInfo={() => open(entry)}
      onDismiss={() => {
        onClose();
        onRemove?.();
        user.dismiss(entry.title!.id);
      }}
    />
  );
}
