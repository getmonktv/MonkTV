// The subtitle lines MonkTV draws over the picture (subtitles.ts: Lines), and the files next to the video it reads itself
// where the engine cannot take one without opening the stream again (Android's Media3, Vega's URL mode).
import { createElement, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Text, View } from 'react-native';
import { type Cue, cueAt, fetchSubtitle, type Lines, lineLayout, parseVtt, subtitleRoom } from '../subtitles';
import type { Fit, SubtitleStyle } from '../types';
import type { VideoProps } from './engine';

type Size = { width: number; height: number };

/** A subtitle file next to the video (x0…xN), not one of the video's own tracks. */
export const isFile = (id: string | null | undefined): id is string => !!id && id.charAt(0) === 'x';

/** Which of the two lines (Controls.secondText 'one-own') is the engine's own track, and which are files read here. */
export function lines(textId: string | null, text2Id: string | null) {
  const own = [textId, text2Id].find((x) => x !== null && !isFile(x)) ?? null;
  return { own, first: isFile(textId) ? textId : null, second: isFile(text2Id) ? text2Id : null };
}

/** The text on screen: each line from its file, or the engine's own track's `ownText` (the one that is not a file). */
export function shown(
  two: ReturnType<typeof lines>,
  ownText: string,
  file1: string,
  file2: string,
  textId: string | null,
): Lines {
  const ownFirst = two.own !== null && two.own === textId;
  return {
    first: two.first ? file1 : ownFirst ? ownText : '',
    second: two.second ? file2 : two.own !== null && !ownFirst ? ownText : '',
  };
}

/** A subtitle file next to the video (Stream.subtitles, track x0…xN): the engine would only take it in a new source (the
 *  stream opened again: Media3) or never (Vega's URL mode), so it is fetched once when picked and drawn here over the picture, at the picture's time minus
 *  the subtitle delay, with a timer to its next change while it plays. */
export function useFileText(p: VideoProps, id: string | null): { text: string; at(seconds: number): void } {
  const file = isFile(id) ? p.stream.subtitles?.[Number(id.slice(1))] : undefined;
  const [cues, setCues] = useState<Cue[]>([]);
  const [text, setText] = useState('');
  const now = useRef({ pos: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined }).current;
  useEffect(() => {
    setCues([]);
    if (!file) return undefined;
    const ac = new AbortController();
    fetchSubtitle(file, ac.signal).then(
      (vtt) => setCues(parseVtt(vtt)),
      () => undefined, // as elsewhere: the choice stays, without text
    );
    return () => ac.abort();
  }, [file]);
  const delay = p.adjustments.textDelay;
  const rate = p.adjustments.speed;
  const at = (pos: number): void => {
    now.pos = pos;
    if (now.timer !== undefined) clearTimeout(now.timer);
    now.timer = undefined;
    const t = pos - delay;
    const c = cueAt(cues, t);
    setText(c.text);
    if (p.paused || c.edge === undefined || c.edge - t >= 10) return;
    const wait = (c.edge - t) / rate;
    now.timer = setTimeout(() => at(now.pos + wait + 0.001), wait * 1000);
  };
  useEffect(() => {
    at(now.pos);
    return () => {
      if (now.timer !== undefined) clearTimeout(now.timer);
    };
  }, [cues, delay, rate, p.paused]);
  return { text: file ? text : '', at };
}

/** The two lines over the picture (subtitles.ts lineLayout: the same block on every device). */
export function Captions(p: {
  lines: Lines;
  look: SubtitleStyle;
  box: Size;
  fit: Fit;
  natural?: Size | undefined;
  /** The system draws the own track's line itself at the bottom (Vega): two of its lines are kept free below. */
  above?: boolean;
}) {
  const room = useSyncExternalStore(subtitleRoom.watch, subtitleRoom.get);
  const l = lineLayout(p.lines, p.look, p.box, p.fit, p.natural, room);
  if (!l) return null;
  const big = l.rows[l.rows.length - 1]!.size;
  return createElement(
    View,
    {
      pointerEvents: 'none',
      style: {
        position: 'absolute',
        left: l.side,
        right: l.side,
        bottom: l.bottom + (p.above ? 2.5 * big : 0),
        alignItems: 'center',
      },
    },
    ...l.rows.map((r, i) =>
      createElement(
        Text,
        {
          key: i,
          style: {
            color: l.color,
            fontSize: r.size,
            lineHeight: Math.round(r.size * 1.25),
            textAlign: 'center',
            ...(l.background === 'box'
              ? { backgroundColor: '#000000BF', paddingHorizontal: Math.round(r.size / 4) }
              : l.background === 'shadow'
                ? { textShadowColor: '#000000', textShadowRadius: 3, textShadowOffset: { width: 0, height: 0 } }
                : {}),
          },
        },
        r.text,
      ),
    ),
  );
}
