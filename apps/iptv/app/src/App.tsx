// Root component: the AppServices provider (ServicesContext from w0), the single persistent player layer outside the
// stack (DESIGN §5.12) and, above it, the shell with the screen stack. The root carries the page background; the shell is
// transparent, so the video shows wherever the top screen leaves its area transparent (Player, Live preview pane).
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { color } from './ui/theme';
import { SafeArea } from './ui/SafeArea';
import { ServicesContext } from './services';
import { createNavStore, type NavStore } from './nav/store';
import { exposeDebug } from './platform/dom';
import { PlayerLayer } from './player/PlayerLayer';
import { KeyCatcher } from './platform/KeyCatcher';
import { Shell } from './shell/Shell';
import type { WebAppServices } from './shell/services';

export function App(p: { services: WebAppServices; nav?: NavStore }) {
  const nav = useMemo(() => p.nav ?? createNavStore(p.services.data.sources().length ? 'live' : 'onboarding'), [p.nav, p.services]);
  exposeDebug('__monktvNav', nav); // as __monktv (main.tsx): the test tools open screens with it
  return (
    <ServicesContext.Provider value={p.services}>
      <View style={s.root}>
        <KeyCatcher />
        <PlayerLayer playback={p.services.playback} muted={p.services.muted} />
        <View style={s.stack}>
          <SafeArea><Shell services={p.services} nav={nav} /></SafeArea>
        </View>
      </View>
    </ServicesContext.Provider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, display: 'flex', backgroundColor: color.bg },
  // Above the player layer (z-index 0): its own stacking context, so every screen and overlay draws over the video.
  stack: { flex: 1, display: 'flex', zIndex: 1 },
});
