// The subtitle lines MonkTV draws over the picture in a page (web, webOS, VIDAA, Tizen): the same block as on phones
// (native/captions.ts) from the same numbers (subtitles.ts: lineMetrics).
import { createElement } from 'react';
import { type Lines, lineMetrics, pictureRect } from '../subtitles';
import { type Fit, SUBTITLE_RGB, type SubtitleStyle } from '../types';

type Size = { width: number; height: number };

const SHADOW = '0 0 3px #000, 0 0 2px #000, 1px 1px 2px #000';

export function Captions(p: { lines: Lines; look: SubtitleStyle; box: Size; fit: Fit; natural?: Size | undefined }) {
  if (!p.lines.first && !p.lines.second) return null;
  const pic = pictureRect(p.box, p.fit, p.natural);
  const m = lineMetrics(p.look, p.box, pic);
  const line = (text: string, size: number) =>
    text
      ? createElement(
          'span',
          {
            style: {
              display: 'block',
              whiteSpace: 'pre-line',
              textAlign: 'center',
              fontSize: size,
              lineHeight: 1.25,
              color: SUBTITLE_RGB[p.look.color],
              ...(p.look.background === 'box'
                ? { backgroundColor: 'rgba(0,0,0,0.75)', padding: '0 0.25em' }
                : p.look.background === 'shadow'
                  ? { textShadow: SHADOW }
                  : {}),
            },
          },
          text,
        )
      : null;
  return createElement(
    'div',
    {
      'data-testid': 'subtitle-lines',
      style: {
        position: 'absolute',
        left: pic.x + pic.width * 0.05,
        right: pic.x + pic.width * 0.05,
        bottom: pic.y + m.lift,
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        alignItems: 'center',
        pointerEvents: 'none',
      },
    },
    line(p.lines.second, m.second),
    line(p.lines.first, m.size),
  );
}
