// A title card's actions, as ARVIO's MediaContextMenu: a finger or OK held on a card, or the remote's Menu key, opens
// them over Home's rows and the Library's grid. A centred dialog on wide screens and TVs, a sheet on phones. Watchlist
// on or off, watched on or off (films: a series is watched episode by episode), Add to list (the list picker, over
// them), and on Continue watching, whose tap plays, playing it from the start, More info (its title page, second as
// ARVIO's Details) and taking the title off the row. A tap or OK on the card still opens or plays it, so neither is
// repeated here.
import { useEffect, useState, type ReactElement } from 'react';
import type { Title } from '@monktv/catalog';
import { useStrings } from '../i18n';
import { lookupHas, useUser, user } from '../state';
import { Dialog, Line, Sheet, toast, useUi } from '../ui';
import { useHintToast } from './hints';
import { ListPicker } from './lists';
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
    startOver: 'Start over',
    info: 'More info',
    lists: 'Add to list…',
    hint: 'Hold a card for its options: Watchlist, watched, Continue watching',
    hintTv: 'Hold OK or press Menu on a card for its options: Watchlist, watched, Continue watching',
  },
  it: {
    add: 'Aggiungi a Da guardare',
    remove: 'Togli da Da guardare',
    watched: 'Segna come visto',
    unwatched: 'Segna come non visto',
    markedWatched: 'Segnato come visto',
    markedUnwatched: 'Segnato come non visto',
    dismiss: 'Rimuovi da Continua a guardare',
    startOver: 'Dall’inizio',
    info: 'Altre info',
    lists: 'Aggiungi a una lista…',
    hint: 'Tieni premuta una card per le sue opzioni: Da guardare, visto, Continua a guardare',
    hintTv: 'Tieni premuto OK o premi Menu su una card per le sue opzioni: Da guardare, visto, Continua a guardare',
  },
};

/** The held card's hint, once per profile, the first time a screen with title cards shows (`when`). */
export function useCardHint(when: boolean): void {
  const u = useUi();
  const t = useStrings(strings);
  useHintToast('home-hold', u.tv ? t.hintTv : t.hint, when);
}

/** `id`: the overlay is `<id>-actions`, its lines `<id>-restart`, `<id>-details`, `<id>-watchlist`, `<id>-watched`,
 *  `<id>-dismiss`, `<id>-add-list` (then the picker is `<id>-lists`, see ListPicker). `onDismiss`: a Continue watching
 *  card (its line has the focus first). `onStartOver`: one that resumes (the title page's Play resumes too; this is the
 *  way to the start, as ARVIO's details have no Start over). `onInfo`: a card whose tap plays (Continue watching): its
 *  title page, after the way to play, as ARVIO's Details after Play. */
export function CardMenu({
  id,
  title,
  onClose,
  onDismiss,
  onStartOver,
  onInfo,
  onDone,
}: {
  id: string;
  title: Title;
  onClose(): void;
  onDismiss?(): void;
  onStartOver?(): void;
  onInfo?(): void;
  /** After a change (the Watchlist, watched, the lists once the picker closes), so the screen can move the focus from
   *  a card that left its row. */
  onDone?(what: 'watchlist' | 'watched' | 'lists'): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const toggle = useWatchlist();
  const entry = useUser((s) => s.entries[title.id]);
  const fav = !!entry?.fav;
  const watched = !!entry?.watched;
  const [picking, setPicking] = useState(false);
  // A held card (touch): whether a source has it, asking the sources that must be asked too, while the menu is open.
  useEffect(() => {
    const ctl = new AbortController();
    lookupHas(title, ctl.signal).catch(() => undefined);
    return () => ctl.abort();
  }, [title]);
  const Overlay = u.stacked ? Sheet : Dialog;
  // The picker opens over the actions, which stay: both close together and the focus goes back to the card.
  const picker = picking ? (
    <ListPicker
      id={id}
      title={title}
      onClose={() => {
        onClose();
        onDone?.('lists');
      }}
    />
  ) : null;
  return (
    <>
      <Overlay
        title={title.name}
        focusKey={`${id}-actions`}
        {...(onDismiss ? { initialFocus: `${id}-dismiss` } : {})}
        onClose={onClose}
        testID={`${id}-actions`}
      >
        {onStartOver ? (
          <Line
            icon="restart"
            label={t.startOver}
            focusKey={`${id}-restart`}
            testID={`${id}-restart`}
            onPress={() => {
              onClose();
              onStartOver();
            }}
          />
        ) : null}
        {onInfo ? (
          <Line
            icon="info"
            label={t.info}
            focusKey={`${id}-details`}
            testID={`${id}-details`}
            onPress={() => {
              onClose();
              onInfo();
            }}
          />
        ) : null}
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
        <Line
          icon="list-add"
          label={t.lists}
          focusKey={`${id}-add-list`}
          testID={`${id}-add-list`}
          onPress={() => setPicking(true)}
        />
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
      {picker}
    </>
  );
}
