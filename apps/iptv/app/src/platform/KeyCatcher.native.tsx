// Android only sends remote keys to a window in which some view has the focus, and no button of the app takes it (the
// focus is norigin's). This invisible view has it; the focus guide keeps the arrows from moving it to a text field,
// which would open the keyboard by itself.
import { useEffect, useRef } from 'react';
import { Keyboard, Platform, TVFocusGuideView, View } from 'react-native';

export function KeyCatcher() {
  const view = useRef<View & { requestTVFocus?(): void }>(null);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => { view.current?.requestTVFocus?.(); });
    return () => sub.remove();
  }, []);
  if (!Platform.isTV) return null;
  return (
    <TVFocusGuideView trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={box}>
      <View ref={view} focusable hasTVPreferredFocus collapsable={false} accessible={false} importantForAccessibility="no" style={box} />
    </TVFocusGuideView>
  );
}
const box = { position: 'absolute', left: 0, top: 0, width: 1, height: 1 } as const;
