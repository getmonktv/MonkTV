// Overlays that hold the remote: a Sheet (bottom on phones, right side on wide screens) and a centered Dialog. Both are
// focus boundaries, take the focus when they open, close on Back and give the focus back to what had it. A phone's
// sheet ends above the bottom tabs and the home indicator.
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import {
  FocusContext,
  getCurrentFocusKey,
  doesFocusableExist,
  setFocus,
  useFocusable,
} from '@noriginmedia/norigin-spatial-navigation';
import { useBack } from '../nav/keys';
import { useFrame } from '../shell/screen';
import { Pressable } from './press';
import { color, scrim, themed, useUi } from './theme';
import { Text } from './Text';

const styles = themed((u) => ({
  cover: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: scrim(0.72),
    zIndex: 20,
  },
  side: {
    position: 'absolute' as const,
    top: 0,
    right: 0,
    bottom: 0,
    width: u.px(720),
    backgroundColor: color.ink,
    paddingHorizontal: u.px(56),
    paddingVertical: u.px(64),
  },
  bottom: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    backgroundColor: color.ink,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 20,
    paddingBottom: 28,
  },
  dialog: {
    alignSelf: 'center' as const,
    marginTop: 'auto' as const,
    marginBottom: 'auto' as const,
    width: u.stacked ? ('88%' as const) : u.px(860),
    backgroundColor: color.stone,
    borderRadius: u.radius.panel,
    padding: u.stacked ? 20 : u.px(48),
  },
  title: { marginBottom: u.stacked ? 12 : u.px(24) },
}));

interface OverlayProps {
  title?: string;
  children: ReactNode;
  onClose(): void;
  /** Focus key of the overlay; its first focusable child gets the focus. */
  focusKey: string;
  testID?: string;
}

function useOverlayFocus(focusKey: string, onClose: () => void) {
  const {
    ref,
    focusKey: key,
    focusSelf,
  } = useFocusable({ focusKey, isFocusBoundary: true, saveLastFocusedChild: true });
  const before = useRef<string | undefined>(undefined);
  useEffect(() => {
    before.current = getCurrentFocusKey();
    focusSelf();
    return () => {
      const to = before.current;
      if (to && doesFocusableExist(to)) void setFocus(to);
    };
  }, [focusSelf]);
  useBack(() => {
    onClose();
  });
  return { ref, key };
}

export function Sheet({ title, children, onClose, focusKey, testID }: OverlayProps): ReactElement {
  const { u, bottom } = useFrame();
  const st = styles(u);
  const { ref, key } = useOverlayFocus(focusKey, onClose);
  return (
    <View style={st.cover} testID={testID}>
      <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel={title} />
      <FocusContext.Provider value={key}>
        <View
          ref={ref}
          style={u.stacked ? [st.bottom, { bottom, maxHeight: u.height - bottom - 48 }] : st.side}
          accessibilityRole="none"
        >
          {title ? (
            <Text variant="title" style={st.title}>
              {title}
            </Text>
          ) : null}
          {children}
        </View>
      </FocusContext.Provider>
    </View>
  );
}

export function Dialog({ title, children, onClose, focusKey, testID }: OverlayProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const { ref, key } = useOverlayFocus(focusKey, onClose);
  return (
    <View style={[st.cover, { justifyContent: 'center' }]} testID={testID}>
      <FocusContext.Provider value={key}>
        <View ref={ref} style={st.dialog}>
          {title ? (
            <Text variant="title" style={st.title}>
              {title}
            </Text>
          ) : null}
          {children}
        </View>
      </FocusContext.Provider>
    </View>
  );
}
