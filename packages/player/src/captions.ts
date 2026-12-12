// The subtitle lines the app draws over the picture on every build, and the subtitle files it reads for engines that
// cannot take one.
import { createElement, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { type LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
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

/** Both lines for an engine that shows one track of its own and leaves subtitle files to the app (`files`). */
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

/** A subtitle file's line at the picture's time minus the subtitle delay, fetched once when picked. A timer wakes it
 *  at the next cue while the picture plays. */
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

/** The two lines over the picture, laid out by `lineLayout` in the box it fills. */
export function Captions(p: {
  lines: Lines;
  look: SubtitleStyle;
  fit: Fit;
  natural?: Size | undefined;
  /** The system draws its own caption at the bottom (Vega): keep two lines free below. */
  above?: boolean;
}) {
  const [box, setBox] = useState<Size>({ width: 0, height: 0 });
  const room = useSyncExternalStore(subtitleRoom.watch, subtitleRoom.get, subtitleRoom.get);
  const l = lineLayout(p.lines, p.look, box, p.fit, p.natural, room);
  const big = l ? l.rows[l.rows.length - 1]!.size : 0;
  return createElement(
    View,
    {
      pointerEvents: 'none',
      style: StyleSheet.absoluteFill,
      onLayout: (e: LayoutChangeEvent) => {
        const { width, height } = e.nativeEvent.layout;
        setBox((b) => (b.width === width && b.height === height ? b : { width, height }));
      },
    },
    l &&
      createElement(
        View,
        {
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
      ),
  );
}
