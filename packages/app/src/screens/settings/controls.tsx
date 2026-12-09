// Settings pieces: a pushed page (header and its scrolling column), a full-screen form, a phone form's key bar and the
// button to the app. The dialogs and section captions every screen uses are the kit's (ui/Dialogs, ui/Group).
import { type ReactElement, type ReactNode } from 'react';
import { KeyboardAvoidingView, Linking, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { platform } from '../../platform';
import { config } from '../../config';
import { useStrings } from '../../i18n';
import { Button, Header, ScrollPage, color, useUi, type HeaderProps } from '../../ui';
import { strings as playerStrings } from '../player/strings';
import { useFrame } from '../../shell/screen';

/** Runs `f` once the change just made has rendered (two frames): its focus target is mounted by then. */
export const after = (f: () => void): void => {
  requestAnimationFrame(() => requestAnimationFrame(f));
};

/** A pushed settings page: the header (Back on touch), then its column. `list`: the children scroll themselves (a long
 *  virtualized list) and fill the rest. */
export function Page({
  header,
  children,
  list,
  narrow,
  testID,
}: {
  header: HeaderProps;
  children: ReactNode;
  list?: boolean;
  /** A form's column (1000 instead of 1240 on wide screens). */
  narrow?: boolean;
  testID: string;
}): ReactElement {
  const frame = useFrame();
  const u = frame.u;
  const column = {
    paddingHorizontal: u.gutter,
    maxWidth: u.stacked ? undefined : u.px(narrow ? 1000 : 1240) + 2 * u.gutter,
  };
  return (
    <View style={{ flex: 1 }} testID="screen-settings">
      <View style={{ flex: 1 }} testID={testID}>
        <View style={column}>
          <Header {...header} />
        </View>
        {list ? (
          <View style={{ flex: 1, paddingBottom: frame.bottom }}>{children}</View>
        ) : (
          <ScrollPage
            keep="page"
            contentStyle={[column, { paddingTop: u.size(8, 16), paddingBottom: frame.bottom + 24 }]}
          >
            {children}
          </ScrollPage>
        )}
      </View>
    </View>
  );
}

/** A full-screen form without the menu (a source, a Home row): the header, then its column. On a phone `bar`, its main
 *  action, sits on the keyboard (KeyboardAvoidingView pads the page by it); the bar keeps clear of the home indicator,
 *  which the keyboard covers too, so the padding leaves it out. */
export function FormPage({
  header,
  bar,
  testID,
  children,
}: {
  header: HeaderProps;
  bar?: ReactNode;
  testID: string;
  children: ReactNode;
}): ReactElement {
  const u = useUi();
  const insets = useSafeAreaInsets();
  const gap = u.size(12, 24);
  const column = { paddingHorizontal: u.gutter, maxWidth: u.stacked ? undefined : u.px(1000) + 2 * u.gutter };
  return (
    <View style={{ flex: 1 }} testID="screen-settings">
      <KeyboardAvoidingView
        enabled={!platform.keyboardOverlay}
        behavior="padding"
        keyboardVerticalOffset={-insets.bottom}
        style={{ flex: 1 }}
        testID={testID}
      >
        <View style={column}>
          <Header {...header} />
        </View>
        <ScrollPage contentStyle={[column, { paddingTop: gap, paddingBottom: gap * 2 }]}>{children}</ScrollPage>
        {u.stacked && bar ? <KeyBar>{bar}</KeyBar> : null}
      </KeyboardAvoidingView>
    </View>
  );
}

/** A phone form's main action at the bottom, on the keyboard when it shows: the page fill with a hairline top edge,
 *  clear of the home indicator. Inside a KeyboardAvoidingView whose offset leaves the inset out. */
export function KeyBar({ children }: { children: ReactNode }): ReactElement {
  const u = useUi();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        paddingHorizontal: u.gutter,
        paddingTop: 12,
        paddingBottom: 12 + insets.bottom,
        backgroundColor: color.ink,
        borderTopWidth: 1,
        borderTopColor: color.hairline,
      }}
    >
      {children}
    </View>
  );
}

/** In a browser that cannot reach a source the app can (no CORS, http from an https page, a portal): the button to the
 *  MonkTV app for this device. Nothing where there is no such link (the apps themselves, TVs). */
export function AppButton({ testID }: { testID: string }): ReactElement | null {
  const label = useStrings(playerStrings).useApp;
  const url = config.appLink?.();
  if (!url) return null;
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <Button
        primary
        label={label}
        focusKey={testID}
        testID={testID}
        onPress={() => void Linking.openURL(url).catch(() => undefined)}
      />
    </View>
  );
}
