// The subtitle lines MonkTV draws over the picture in a page (web, webOS, VIDAA, Tizen, desktop): the same block as on
// phones (native/captions.ts), from the same layout (subtitles.ts lineLayout).
import { createElement, useSyncExternalStore } from 'react';
import { type Lines, lineLayout, subtitleRoom } from '../subtitles';
import type { Fit, SubtitleStyle } from '../types';

type Size = { width: number; height: number };

const SHADOW = '0 0 3px #000, 0 0 2px #000, 1px 1px 2px #000';
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

export function Captions(p: { lines: Lines; look: SubtitleStyle; box: Size; fit: Fit; natural?: Size | undefined }) {
  const room = useSyncExternalStore(subtitleRoom.watch, subtitleRoom.get, subtitleRoom.get);
  const l = lineLayout(p.lines, p.look, p.box, p.fit, p.natural, room);
  if (!l) return null;
  return createElement(
    'div',
    {
      'data-testid': 'subtitle-lines',
      style: {
        position: 'absolute',
        left: l.side,
        right: l.side,
        bottom: l.bottom,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        fontFamily: FONT,
        pointerEvents: 'none',
      },
    },
    ...l.rows.map((r, i) =>
      createElement(
        'span',
        {
          key: i,
          style: {
            display: 'block',
            whiteSpace: 'pre-line',
            textAlign: 'center',
            fontSize: r.size,
            lineHeight: 1.25,
            color: l.color,
            ...(l.background === 'box'
              ? { backgroundColor: 'rgba(0,0,0,0.75)', padding: '0 0.25em' }
              : l.background === 'shadow'
                ? { textShadow: SHADOW }
                : {}),
          },
        },
        r.text,
      ),
    ),
  );
}
