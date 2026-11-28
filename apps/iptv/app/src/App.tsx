// Root component: the AppServices provider (ServicesContext from w0), the shell with the screen stack, and the single
// persistent player layer outside the stack (DESIGN §5.12).
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { ServicesContext } from './services';
import { createNavStore, type NavStore } from './nav/store';
import { PlayerLayer } from './player/PlayerLayer.web';
import { Shell } from './shell/Shell';
import type { WebAppServices } from './shell/services';

export function App(p: { services: WebAppServices; nav?: NavStore }) {
  const nav = useMemo(() => p.nav ?? createNavStore(p.services.data.sources().length ? 'live' : 'onboarding'), [p.nav, p.services]);
  return (
    <ServicesContext.Provider value={p.services}>
      <View style={s.root}>
        <Shell services={p.services} nav={nav} />
        <PlayerLayer playback={p.services.playback} muted={p.services.muted} />
      </View>
    </ServicesContext.Provider>
  );
}

const s = StyleSheet.create({ root: { flex: 1, display: 'flex' } });
