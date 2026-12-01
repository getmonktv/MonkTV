// Root and Gradient of the DOM targets (react-native-web).
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GetBoundingClientRectAdapter, init } from '@noriginmedia/norigin-spatial-navigation';

let focusReady = false;

export function domRoot(o: { lowEnd: boolean; start(): void }) {
  return function Root(props: { children: ReactNode }): ReactNode {
    // During the first render: children register focusables in their effects, which run before ours.
    if (!focusReady) {
      focusReady = true;
      o.start();
      // Fewer layout passes on slow TVs, as norigin's performance notes advise. A measure is one getBoundingClientRect,
      // not a walk up the offsetParent chain (norigin re-measures siblings on every press).
      init({
        layoutAdapter: GetBoundingClientRectAdapter,
        ...(o.lowEnd ? { throttle: 100, throttleKeypresses: true } : {}),
      });
    }
    return <SafeAreaProvider>{props.children}</SafeAreaProvider>;
  };
}

const TO = { up: 'to top', down: 'to bottom', left: 'to left', right: 'to right' } as const;

export function Gradient(props: {
  colors: string[];
  direction: 'up' | 'down' | 'left' | 'right';
  style?: unknown;
}): ReactNode {
  // react-native-web passes backgroundImage through to CSS.
  const bg = {
    pointerEvents: 'none',
    backgroundImage: `linear-gradient(${TO[props.direction]}, ${props.colors.join(', ')})`,
  };
  return <View style={[bg as never, props.style as never]} />;
}
