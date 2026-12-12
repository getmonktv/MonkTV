// The subtitle lines MonkTV draws over the picture, the same on every build (pages draw them with react-native-web), and
// the files next to the video the app reads itself where the engine takes none (Media3, Vega's URL mode, AVPlayer).
import { createElement, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Text, View } from 'react-native';
import {
  type Cue,
  cueAt,
  fetchSubtitle,
  fileIndex,
  isFile,
  type Lines,
  lineLayout,
  parseVtt,
  type Size,
  subtitleRoom,
} from './subtitles';
import { type Fit, SUBTITLE_BOX, SUBTITLE_SHADOW, type SubtitleStyle } from './types';
import type { VideoProps } from './native/engine';

/** The two lines of an engine that shows one own track (Controls.secondText 'one-own') while the app reads the files
 *  (`files`; else none are read here): `own` is the track the engine shows, `setOwn` takes its text as the engine hands
 *  it over ('' when it goes), `at` the picture's time for the files. Android, AVPlayer and Vega share it. */
export function useLines(p: VideoProps, files = true) {
  const own = [p.textId, p.text2Id].find((x) => x !== null && !isFile(x)) ?? null;
  const [ownText, setOwn] = useState('');
  useEffect(() => setOwn(''), [own]);
  const one = useFileText(p, files && isFile(p.textId) ? p.textId : null);
  const two = useFileText(p, files && isFile(p.text2Id) ? p.text2Id : null);
  const ownFirst = own !== null && own === p.textId;
  const lines: Lines = {
    first: isFile(p.textId) ? one.text : ownFirst ? ownText : '',
    second: isFile(p.text2Id) ? two.text : own !== null && !ownFirst ? ownText : '',
  };
  return {
    own,
    lines,
    setOwn,
    at(seconds: number) {
      one.at(seconds);
      two.at(seconds);
    },
  };
}

/** A subtitle file next to the video (Stream.subtitles, track x0…xN): the engine would only take it in a new source (the
 *  stream opened again: Media3) or never (Vega's URL mode), so it is fetched once when picked and drawn here over the picture, at the picture's time minus
 *  the subtitle delay, with a timer to its next change while it plays. */
function useFileText(p: VideoProps, id: string | null): { text: string; at(seconds: number): void } {
  const file = isFile(id) ? p.stream.subtitles?.[fileIndex(id)] : undefined;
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
    if (!file) return; // called on every time update, also with no file picked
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
      testID: 'subtitle-lines',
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
              ? { backgroundColor: SUBTITLE_BOX, paddingHorizontal: Math.round(r.size / 4) }
              : l.background === 'shadow'
                ? SUBTITLE_SHADOW
                : {}),
          },
        },
        r.text,
      ),
    ),
  );
}
