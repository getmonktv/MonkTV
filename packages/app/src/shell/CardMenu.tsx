// A title card's actions, as ARVIO's MediaContextMenu: a finger or OK held on a card, or the remote's Menu key, opens
// them over Home's rows and the Library's grid. A centred dialog on wide screens and TVs, a sheet on phones. Watchlist
// on or off, watched on or off (films: a series is watched episode by episode), and on Continue watching taking the
// title off the row. A tap or OK on the card still opens or plays it, so neither is repeated here.
import type { ReactElement } from 'react';
import type { Title } from '@monktv/catalog';
import { useStrings } from '../i18n';
import { useUser, user } from '../state';
import { Dialog, Line, Sheet, toast, useUi } from '../ui';
import { useHintToast } from './hints';
import { useWatchlist } from './watchlist';

const strings = {
  en: {
    add: 'Add to Watchlist',
    remove: 'Remove from Watchlist',
    watched: 'Mark as watched',
    unwatched: 'Mark as not watched',
    markedWatched: 'Marked as watched',
    markedUnwatched: 'Marked as not watched',
    dismiss: 'Remove from Continue watching',
    hint: 'Hold a card for its options: Watchlist, watched, Continue watching',
    hintTv: 'Hold OK or press Menu on a card for its options: Watchlist, watched, Continue watching',
  },
  it: {
    add: 'Aggiungi a Da vedere',
    remove: 'Togli da Da vedere',
    watched: 'Segna come visto',
    unwatched: 'Segna come da vedere',
    markedWatched: 'Segnato come visto',
    markedUnwatched: 'Segnato come non visto',
    dismiss: 'Rimuovi da Continua a guardare',
    hint: 'Tieni premuta una card per le sue opzioni: Da vedere, visto, Continua a guardare',
    hintTv: 'Tieni premuto OK o premi Menu su una card per le sue opzioni: Da vedere, visto, Continua a guardare',
  },
};

/** The held card's hint, once per profile, the first time a screen with title cards shows (`when`). */
export function useCardHint(when: boolean): void {
  const u = useUi();
  const t = useStrings(strings);
  useHintToast('home-hold', u.tv ? t.hintTv : t.hint, when);
}

/** `id`: the overlay is `<id>-actions`, its lines `<id>-watchlist`, `<id>-watched`, `<id>-dismiss`. `onDismiss`: a
 *  Continue watching card (its line has the focus first). */
export function CardMenu({
  id,
  title,
  onClose,
  onDismiss,
  onDone,
}: {
  id: string;
  title: Title;
  onClose(): void;
  onDismiss?(): void;
  /** After a change (the Watchlist, watched), so the screen can move the focus from a card that left its row. */
  onDone?(what: 'watchlist' | 'watched'): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const toggle = useWatchlist();
  const entry = useUser((s) => s.entries[title.id]);
  const fav = !!entry?.fav;
  const watched = !!entry?.watched;
  const Overlay = u.stacked ? Sheet : Dialog;
  return (
    <Overlay
      title={title.name}
      focusKey={`${id}-actions`}
      {...(onDismiss ? { initialFocus: `${id}-dismiss` } : {})}
      onClose={onClose}
      testID={`${id}-actions`}
    >
      <Line
        icon={fav ? 'bookmark-on' : 'bookmark'}
        label={fav ? t.remove : t.add}
        focusKey={`${id}-watchlist`}
        testID={`${id}-watchlist`}
        onPress={() => {
          onClose();
          toggle(title);
          onDone?.('watchlist');
        }}
      />
      {title.type === 'movie' ? (
        <Line
          icon={watched ? 'eye-off' : 'check'}
          label={watched ? t.unwatched : t.watched}
          focusKey={`${id}-watched`}
          testID={`${id}-watched`}
          onPress={() => {
            onClose();
            user.setWatched(title.id, !watched, { title });
            toast(watched ? t.markedUnwatched : t.markedWatched);
            onDone?.('watched');
          }}
        />
      ) : null}
      {onDismiss ? (
        <Line
          icon="eye-off"
          label={t.dismiss}
          focusKey={`${id}-dismiss`}
          testID={`${id}-dismiss`}
          onPress={onDismiss}
        />
      ) : null}
    </Overlay>
  );
}
