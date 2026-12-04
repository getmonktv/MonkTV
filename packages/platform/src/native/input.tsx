// Where remote keys come from on Android and iOS (react-native-tvos). Vega's are in input.kepler.tsx, which Metro picks
// on that platform; TypeScript sees this file for both.
import { useEffect, useRef, type ReactNode } from 'react';
import { BackHandler, Keyboard, Platform as RN, TVEventHandler, TVFocusGuideView, View } from 'react-native';
import type { RawRemoteEvent } from './remote';

/** Every remote event, once per app. */
export function listenRemote(send: (e: RawRemoteEvent) => void): void {
  TVEventHandler.addListener((e) => {
    // tvOS Menu reaches BackHandler by itself.
    if (RN.OS === 'ios' && e.eventType === 'menu') return;
    send(e);
  });
}

/** Leaves the app on an unconsumed Back; undefined where the system does it (tvOS) or apps do not quit (iOS). */
export const exitApp: (() => void) | undefined = RN.OS === 'android' ? () => BackHandler.exitApp() : undefined;

const box = { position: 'absolute', left: 0, top: 0, width: 1, height: 1 } as const;

/** Android TV sends remote keys only to a window where some view has the focus, and no button takes it (the focus is
 *  norigin's). This invisible view has it; the guide keeps arrows from moving it to a text field, which would open
 *  the keyboard by itself. */
export function KeyCatcher(): ReactNode {
  const view = useRef<{ requestTVFocus?(): void }>(null);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      view.current?.requestTVFocus?.();
    });
    return () => sub.remove();
  }, []);
  if (!RN.isTV) return null;
  return (
    <TVFocusGuideView trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={box}>
      <View
        ref={view as never}
        focusable
        hasTVPreferredFocus
        collapsable={false}
        accessible={false}
        importantForAccessibility="no"
        style={box}
      />
    </TVFocusGuideView>
  );
}
