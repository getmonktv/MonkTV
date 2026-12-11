// Subtitle files next to the video, drawn by the app over the picture where the engine cannot take one without opening
// the stream again (Android's Media3, Vega's URL mode). With the user's look and the subtitle delay.
import { createElement, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { type Cue, cueAt, fetchSubtitle, parseVtt } from '../subtitles';
import { SUBTITLE_RGB, type SubtitleStyle } from '../types';
import type { VideoProps } from './engine';

type Size = { width: number; height: number };

/** A subtitle file next to the video (x0…xN), not one of the video's own tracks. */
export const isFile = (id: string | null | undefined): id is string => !!id && id.charAt(0) === 'x';

/** The two lines (Controls.secondText 'one-own'): the engine's own track, if one of them is, shows at the bottom; the
 *  files are drawn here, `raised` above the line below them. */
export function lines(textId: string | null, text2Id: string | null) {
  const own = [textId, text2Id].find((x) => x !== null && !isFile(x)) ?? null;
  return {
    own,
    first: isFile(textId) ? textId : null,
    second: isFile(text2Id) ? text2Id : null,
    /** The first line is a file drawn above the engine's own second line. */
    firstRaised: own !== null && own === text2Id,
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

/** A file's line, placed and drawn as Media3 draws the video's own: 5.33 % of the box's height at 100 %, 8 % above its
 *  bottom, raised by `position` % of it; `inset`: what zoom cuts off each side (dp). */
export function FileText(p: {
  text: string;
  look: SubtitleStyle;
  box: Size;
  inset?: { x: number; y: number };
  /** Above another line: raised by two of its lines (as mpv's second line). */
  raised?: boolean;
}) {
  const h = Math.min(p.box.width, p.box.height);
  const cut = p.inset ?? { x: 0, y: 0 };
  const boxed = p.look.background === 'box';
  const size = Math.max(1, Math.round(h * 0.0533 * (p.look.size / 100)));
  return createElement(
    View,
    {
      pointerEvents: 'none',
      style: {
        position: 'absolute',
        left: cut.x,
        right: cut.x,
        bottom: cut.y + h * (0.08 + p.look.position / 100) + (p.raised ? 2 * 1.25 * size : 0),
        alignItems: 'center',
      },
    },
    createElement(
      Text,
      {
        style: {
          color: SUBTITLE_RGB[p.look.color],
          fontSize: size,
          textAlign: 'center',
          ...(boxed
            ? { backgroundColor: '#000000BF', paddingHorizontal: 4 }
            : { textShadowColor: '#000000', textShadowRadius: 3, textShadowOffset: { width: 0, height: 0 } }),
        },
      },
      p.text,
    ),
  );
}
