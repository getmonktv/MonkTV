// A poster as a grid shows it: 2:3 art on stone with the name as a fallback, an optional rank, no shadow, radius 6, the
// ring and a slight lift when focused. The grid cell around it is the focusable; this only shows. `children` go under
// the art (captions).
import { createContext, memo, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { useLatest } from '../nav/keys';
import { View } from 'react-native';
import { useStore } from 'zustand';
import type { Title } from '@monktv/catalog';
import { upcomingDate, useLang, useStrings } from '../i18n';
import { askHas, availability, knownHas, lookupHas, onHas } from '../state/available';
import { coolTitle, warmCards, warmTitle } from '../state';
import { platform } from '../platform';
import { Icon } from './Icon';
import { atRest } from './keyRest';
import { Img } from './Image';
import { MotionView, useLift } from './motion';
import { CardFocus } from './press';
import { OnMedia, color, media, motion, useUi, type Ui } from './theme';
import { Text } from './Text';

/** The watched tick's size and its inset from the art's edges. */
const tickOf = (u: Ui): { s: number; pad: number } => ({ s: u.size(20, 36), pad: u.size(6, 12) });

/** A watched title's mark: a small accent tick at the art's bottom right. Inside the art's box. */
export const Watched = memo(function Watched({ u }: { u: Ui }): ReactElement {
  const { s, pad } = tickOf(u);
  return (
    <View
      style={{
        position: 'absolute',
        right: pad,
        bottom: pad,
        width: s,
        height: s,
        borderRadius: s / 2,
        backgroundColor: color.solid,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityLabel="✓"
      testID="watched"
    >
      <Icon name="check" size={s * 0.7} color={color.onSolid} />
    </View>
  );
});

const noteStrings = {
  en: { none: 'No source', noneSaid: 'None of your sources has it', out: 'Out {date}' },
  it: { none: 'Nessuna fonte', noneSaid: 'Nessuna delle tue fonti ce l’ha', out: 'Esce il {date}' },
};

/** Whether none of the user's sources has the title (state/available): from the device once the keys rest, while
 *  mounted; a known answer shows at once, and one the title gets later (it was rested on) when it comes. Focused at
 *  rest, the sources that must be asked are asked too, until the focus leaves. Only "none" re-renders the note. */
function useNone(t: Title | undefined, focused: boolean): boolean {
  const gen = useStore(availability, (s) => s.gen);
  const [none, setNone] = useState(() => !!t && knownHas(t) === false);
  useEffect(() => {
    if (!t) return setNone(false);
    const read = (): void => setNone(knownHas(t) === false);
    const heard = onHas(t.id, read);
    if (knownHas(t) !== null) {
      read();
      return heard;
    }
    let live = true;
    const off = atRest(() => {
      void askHas(t).then(() => {
        if (live) read();
      });
    });
    return () => {
      live = false;
      off();
      heard();
    };
  }, [t, gen]);
  useEffect(() => {
    if (!t || !focused) return undefined;
    const ctl = new AbortController();
    const off = atRest(() => {
      lookupHas(t, ctl.signal).catch(() => undefined);
    });
    return () => {
      off();
      ctl.abort();
    };
  }, [t, focused, gen]);
  return none;
}

/** A finger holds the grid cell around (PosterGrid): its title is rested on, as a focused one. */
export const HeldCell = createContext(false);

/** The title the user rests on (focused at rest, or held): its detail, backdrop and logo start now (`warmTitle`), so
 *  its page opens with them; given up when the focus or the finger leaves before it opened. */
function useWarm(t: Title, on: boolean): void {
  useEffect(() => {
    if (!on) return undefined;
    let started = false;
    const off = atRest(() => {
      started = true;
      warmTitle(t);
    });
    return () => {
      off();
      if (started) coolTitle(t.id);
    };
  }, [t, on]);
}

// The cards in view, once the view rests: a phone never rests on a card (a tap is not a rest), so their title pages'
// logos and backdrops start before the tap (state's `warmCards`). Each list says which of its titles are in view, at
// most 8 a row (a row's, each grid row's); they warm once no list has scrolled for `motion.viewRestMs` and the keys
// rest, and stop when the view moves. Never on a TV: the card the focus rests on is warmed there (`useWarm`), and a
// slow TV's rest is the next key's time.
const inView = new Map<string, readonly Title[]>();
let viewTimer: ReturnType<typeof setTimeout> | undefined;
let viewOff = (): void => undefined;
function viewMoved(): void {
  if (viewTimer !== undefined) clearTimeout(viewTimer);
  viewOff();
  viewOff = () => undefined;
  warmCards([]);
  viewTimer = setTimeout(() => {
    viewTimer = undefined;
    viewOff = atRest(() => warmCards([...inView.values()].flat()));
  }, motion.viewRestMs);
}
/** A list of cards scrolled (a finger, a wheel): the view is not at rest. */
export function noteScroll(): void {
  if (!platform.isTV) viewMoved();
}
/** The titles `list` shows in view now (at most 8 of each of its rows), or none. */
export function showInView(list: string, titles: readonly (Title | undefined)[] | undefined): void {
  if (platform.isTV) return;
  const shown = (titles ?? []).filter((t): t is Title => !!t);
  const was = inView.get(list);
  if (was && was.length === shown.length && was.every((t, i) => t.id === shown[i]!.id)) return;
  if (shown.length) inView.set(list, shown);
  else if (!inView.delete(list)) return;
  viewMoved();
}
/** `showInView` for a mounted list: none once it unmounts. */
export function useInView(list: string, titles: readonly (Title | undefined)[]): void {
  const now = useLatest(titles);
  const key = titles.map((t) => (t ? t.id : '')).join(' ');
  useEffect(() => {
    showInView(list, now.current);
  }, [list, key]);
  useEffect(() => () => showInView(list, undefined), [list]);
}

/** What a title's card says at the bottom left of its art: the date of a release still to come ("12 mar"), else
 *  "No source" when none of the user's sources has it. Nothing otherwise. Inside the art's box; it leaves room for the
 *  watched tick. */
export const TitleNote = memo(function TitleNote({
  of,
  u,
  width,
  watched,
  focused = false,
  top = false,
}: {
  of: Title;
  u: Ui;
  width: number;
  watched?: boolean;
  /** Focused (keys) or held (a finger): at rest, the sources that must be asked are asked for this title, and its
   *  page's detail and art start (`warmTitle`). */
  focused?: boolean;
  /** At the top left (an opened TV card: its logo and synopsis are at the bottom). */
  top?: boolean;
}): ReactElement | null {
  const t = useStrings(noteStrings);
  const date = upcomingDate(of.released, useLang());
  const held = useContext(HeldCell);
  const rested = focused || held;
  const none = useNone(date ? undefined : of, rested);
  useWarm(of, rested);
  // Watched: the tick has its place, and says more.
  const label = date ?? (none && !watched ? t.none : undefined);
  if (!label) return null;
  const { s, pad } = tickOf(u);
  const tick = watched ? s + pad : 0;
  return (
    <OnMedia.Provider value={true}>
      <View
        style={{
          position: 'absolute',
          left: pad,
          ...(top ? { top: pad } : { bottom: pad }),
          maxWidth: width - pad * 2 - tick,
          height: u.chip,
          paddingHorizontal: pad * 0.7,
          borderRadius: u.radius.pill,
          backgroundColor: media.scrim,
          justifyContent: 'center',
        }}
        accessibilityLabel={date ? t.out.replace('{date}', date) : t.noneSaid}
        testID={date ? 'upcoming' : 'no-source'}
      >
        {/* A phone's 108 pt poster: the small size, so "Nessuna fonte" fits; a TV's: the caption, read from the sofa. */}
        <Text
          variant={u.stacked ? 'label' : 'caption'}
          numberOfLines={1}
          style={{ lineHeight: u.chip, textTransform: 'none', letterSpacing: 0 }}
        >
          {label}
        </Text>
      </View>
    </OnMedia.Provider>
  );
});

/** A title's poster: what a grid of titles prefetches (PosterGrid's `imageOf`). */
export const posterOf = (t: { poster?: string }): string | undefined => t.poster;
/** A grid of titles' `titleOf`: its cells in view warm their page. */
export const asTitle = (t: Title): Title => t;

interface PosterProps {
  name: string;
  image: string | undefined;
  width: number;
  height: number;
  focused: boolean;
  /** 1-based rank of a Top 10 list; 0 or undefined for none. */
  rank?: number;
  /** Watched: a tick on the art. */
  watched?: boolean;
  /** The title it shows: its note (TitleNote). */
  of?: Title;
  children?: ReactNode;
}

export const Poster = memo(function Poster({
  name,
  image,
  width,
  height,
  focused,
  rank,
  watched,
  of,
  children,
}: PosterProps): ReactElement {
  const u = useUi();
  const pad = u.size(6, 12);
  const moved = useLift(u, focused, false);
  return (
    <MotionView style={moved as object} accessibilityLabel={name}>
      <View style={[{ width, height }, CardFocus.shadow(u, focused)]}>
        <View
          style={{
            width,
            height,
            borderRadius: u.radius.poster,
            backgroundColor: color.stone,
            overflow: 'hidden',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text
            variant="caption"
            tone="ash"
            numberOfLines={4}
            style={{ position: 'absolute', left: pad, right: pad, textAlign: 'center' }}
          >
            {name}
          </Text>
          <Img uri={image} width={width} height={height} />
          {rank ? (
            <OnMedia.Provider value={true}>
              <View
                style={{
                  position: 'absolute',
                  top: pad,
                  left: pad,
                  minWidth: u.chip,
                  height: u.chip,
                  paddingHorizontal: pad * 0.7,
                  borderRadius: u.radius.pill,
                  backgroundColor: media.scrim,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text variant="caption" style={{ lineHeight: u.chip }}>
                  {String(rank)}
                </Text>
              </View>
            </OnMedia.Provider>
          ) : null}
          {of ? <TitleNote of={of} u={u} width={width} watched={watched} focused={focused} /> : null}
          {watched ? <Watched u={u} /> : null}
        </View>
        <CardFocus u={u} radius={u.radius.poster} on={focused} />
      </View>
      {children}
    </MotionView>
  );
});
