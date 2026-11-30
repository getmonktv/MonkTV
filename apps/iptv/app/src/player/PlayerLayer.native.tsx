// The single persistent player layer (DESIGN §5.12) of the native builds: one surface, mounted once below the screen
// stack and never moved in the tree. Layout modes only change its box, as on the web (PlayerLayer.tsx): hidden (1x1 and
// transparent: a view without a size may never be laid out, and then its source never starts), preview/mini (the
// rectangle the screen reported, in window coordinates) and full.
import { useEffect, useState } from 'react';
import { View, type ViewStyle } from 'react-native';
import { NativeVideoSurface } from '@tuo/player-native/surface';
import { SystemBars } from '../platform/SystemBars.native';
import type { AppPlaybackController } from './controller';
import { nativePlayer } from './create.native';

export function PlayerLayer(p: { playback: AppPlaybackController; muted: boolean }) {
  const player = nativePlayer(p.muted);
  const [layout, setLayout] = useState(p.playback.state().layout);
  useEffect(() => p.playback.on((s) => setLayout(s.layout)), [p.playback]);
  const r = p.playback.rect();
  const box: ViewStyle = layout === 'full'
    ? { left: 0, top: 0, right: 0, bottom: 0, backgroundColor: '#000' }
    : layout === 'hidden' || !r
      ? { left: 0, top: 0, width: 1, height: 1, opacity: 0 }
      : { left: r.x, top: r.y, width: r.width, height: r.height, backgroundColor: '#000' };
  return (
    <>
      <SystemBars hidden={layout === 'full'} />
      <View testID="player-layer" collapsable={false} pointerEvents="none" style={[base, box]}>
        <NativeVideoSurface player={player} style={fill} />
      </View>
    </>
  );
}

const base = { position: 'absolute', zIndex: 0, overflow: 'hidden' } as const;
const fill = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } as const;
