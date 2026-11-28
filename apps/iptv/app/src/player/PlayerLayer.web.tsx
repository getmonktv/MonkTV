// The single persistent player layer (DESIGN §5.12): one <video>, mounted once at the root outside the screen stack
// and never re-parented (the HTML spec pauses a media element removed from the document). Layout modes only change
// its box: hidden (0×0, still in the document), preview/mini (the rectangle the screen reported, viewport coordinates),
// full. Stacking: the layer is the first child of the app root and sits BELOW the screen stack (App.tsx gives the stack a
// higher z-index and the shell a transparent background), so the Player HUD, overlays, pickers and error messages, and the
// Live overlays in preview mode, always draw over the video. Screens that show video leave that area transparent.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { AppPlaybackController } from './controller';

export function PlayerLayer(p: { playback: AppPlaybackController; muted: boolean }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [layout, setLayout] = useState(p.playback.state().layout);
  useEffect(() => {
    if (ref.current) p.playback.attachSurface(ref.current);
    return p.playback.on((s) => setLayout(s.layout));
  }, [p.playback]);
  const r = p.playback.rect();
  const style: CSSProperties = layout === 'full'
    ? { position: 'fixed', left: 0, top: 0, width: '100%', height: '100%', zIndex: 0, background: '#000' }
    : layout === 'hidden' || !r
      ? { position: 'fixed', left: 0, top: 0, width: 0, height: 0, opacity: 0, pointerEvents: 'none', zIndex: 0 }
      : { position: 'fixed', left: r.x, top: r.y, width: r.width, height: r.height, zIndex: 0, background: '#000' };
  return <video ref={ref} data-testid="player-layer" data-layout={layout} muted={p.muted} playsInline style={style} />;
}
