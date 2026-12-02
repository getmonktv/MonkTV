// Overlays that hold the remote: a Sheet (bottom on phones, right side on wide screens) and a centered Dialog. Both
// render in the layer (over the tabs and the video), are focus boundaries, take the focus when they open and give it
// back to what had it when they close. They are modal: Back closes them, every other key stays with them (`pass` lets
// some go on to the screen below). On touch a sheet has a close button.
import { useEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  FocusContext,
  getCurrentFocusKey,
  doesFocusableExist,
  setFocus,
  useFocusable,
} from '@noriginmedia/norigin-spatial-navigation';
import type { Key } from '@monktv/platform/types';
import { useStrings } from '../i18n';
import { useKey } from '../nav/keys';
import { shellStrings } from '../shell/strings';
import { IconButton } from './IconButton';
import { Portal } from './Layer';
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
    bottom: 0,
    backgroundColor: color.ink,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 20,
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
  head: { flexDirection: 'row' as const, alignItems: 'center' as const, marginBottom: u.stacked ? 12 : u.px(24) },
}));

interface OverlayProps {
  title?: string;
  children: ReactNode;
  onClose(): void;
  /** Focus key of the overlay. */
  focusKey: string;
  /** The child that takes the focus when it opens; else the first. */
  initialFocus?: string;
  /** Keys that go on to the screen below (CH± over the account dialog). Every other key stays here. */
  pass?: readonly Key[];
  testID?: string;
}

interface SheetProps extends OverlayProps {
  /** 'full': from the status bar to the bottom on phones (a long list with a filter at the top); the side sheet
   *  elsewhere. Default: as tall as its content. */
  size?: 'auto' | 'full';
}

function useOverlayFocus(p: OverlayProps) {
  const { ref, focusKey, focusSelf } = useFocusable({
    focusKey: p.focusKey,
    isFocusBoundary: true,
    saveLastFocusedChild: true,
    ...(p.initialFocus ? { preferredChildFocusKey: p.initialFocus } : {}),
  });
  const before = useRef<string | undefined>(undefined);
  useEffect(() => {
    before.current = getCurrentFocusKey();
    focusSelf();
    return () => {
      const to = before.current;
      if (to && doesFocusableExist(to)) void setFocus(to);
    };
  }, [focusSelf]);
  const close = useRef(p.onClose);
  close.current = p.onClose;
  // Modal: Back closes it, every other key goes to the focus system (or on, for `pass`).
  useKey((e) => {
    if (e.key === 'back') {
      if (e.type === 'down' && !e.repeat) close.current();
      return true;
    }
    return p.pass && p.pass.indexOf(e.key) >= 0 ? false : 'focus';
  });
  return { ref, focusKey };
}

function SheetBody(p: SheetProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const insets = useSafeAreaInsets();
  const t = useStrings(shellStrings);
  const { ref, focusKey } = useOverlayFocus(p);
  const full = p.size === 'full';
  const box = !u.stacked
    ? st.side
    : full
      ? [st.bottom, { top: insets.top, paddingBottom: 20 + insets.bottom }]
      : [st.bottom, { paddingBottom: 20 + insets.bottom, maxHeight: u.height - insets.top - 24 }];
  return (
    <View style={st.cover} testID={p.testID}>
      <Pressable style={{ flex: 1 }} onPress={p.onClose} accessibilityLabel={t.close} />
      <FocusContext.Provider value={focusKey}>
        <View ref={ref} style={box} accessibilityRole="none">
          {u.tv ? (
            p.title ? (
              <Text variant="title" style={st.title}>
                {p.title}
              </Text>
            ) : null
          ) : (
            <View style={st.head}>
              <Text variant="title" numberOfLines={1} style={{ flex: 1 }}>
                {p.title ?? ''}
              </Text>
              <IconButton
                icon="close"
                label={t.close}
                onPress={p.onClose}
                testID="sheet-close"
                size={44}
                focusable={false}
              />
            </View>
          )}
          {p.children}
        </View>
      </FocusContext.Provider>
    </View>
  );
}

function DialogBody(p: OverlayProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const insets = useSafeAreaInsets();
  const { ref, focusKey } = useOverlayFocus(p);
  return (
    // Centred in the safe area: clear of the notch, the home indicator and (the layer's padding) the keyboard.
    <View
      style={[st.cover, { justifyContent: 'center', paddingTop: insets.top, paddingBottom: insets.bottom }]}
      testID={p.testID}
    >
      <FocusContext.Provider value={focusKey}>
        <View ref={ref} style={st.dialog}>
          {p.title ? (
            <Text variant="title" style={st.title}>
              {p.title}
            </Text>
          ) : null}
          {p.children}
        </View>
      </FocusContext.Provider>
    </View>
  );
}

export function Sheet(p: SheetProps): ReactElement {
  return (
    <Portal>
      <SheetBody {...p} />
    </Portal>
  );
}

export function Dialog(p: OverlayProps): ReactElement {
  return (
    <Portal>
      <DialogBody {...p} />
    </Portal>
  );
}
