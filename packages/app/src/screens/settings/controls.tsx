// Settings pieces: a pushed page (header and its scrolling column), a full-screen form, a phone form's key bar and the
// button to the app. The dialogs and section captions every screen uses are the kit's (ui/Dialogs, ui/Group).
import { useEffect, type ReactElement, type ReactNode } from 'react';
import { Linking, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { config } from '../../config';
import { useStrings } from '../../i18n';
import {
  Button,
  Focusable,
  Header,
  KeyboardRoom,
  Ring,
  ScrollPage,
  Switch,
  color,
  ringRoom,
  useUi,
  type HeaderProps,
  liftToasts,
  type Ui,
} from '../../ui';
import { strings as playerStrings } from '../player/strings';
import { useFrame } from '../../shell/screen';

/** Runs `f` once the change just made has rendered (two frames): its focus target is mounted by then. */
export const after = (f: () => void): void => {
  requestAnimationFrame(() => requestAnimationFrame(f));
};

/** A form's column: 1000 wide in the middle of a wide screen, whose menu is away. */
const formColumn = (u: Ui): ViewStyle => ({
  paddingHorizontal: u.gutter,
  ...(u.stacked ? {} : { width: '100%', maxWidth: u.px(1000) + 2 * u.gutter, alignSelf: 'center' }),
});

/** A pushed settings page: the header (Back on touch), then its column. `list`: the children scroll themselves (a long
 *  virtualized list, with `Frame.bottom` as its `end`) and fill the rest. */
export function Page({
  header,
  children,
  list,
  form,
  testID,
}: {
  header: HeaderProps;
  children: ReactNode;
  list?: boolean;
  /** A form's column: a page without the menu (the chooser of what to add). */
  form?: boolean;
  testID: string;
}): ReactElement {
  const frame = useFrame();
  const u = frame.u;
  const column = form
    ? formColumn(u)
    : { paddingHorizontal: u.gutter, maxWidth: u.stacked ? undefined : u.px(1240) + 2 * u.gutter };
  return (
    <View style={{ flex: 1 }} testID="screen-settings">
      <View style={{ flex: 1 }} testID={testID}>
        <View style={column}>
          <Header {...header} />
        </View>
        {list ? (
          <View style={{ flex: 1 }}>{children}</View>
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
 *  action, sits on the keyboard (KeyboardRoom). */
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
  const gap = u.size(12, 24);
  const column = formColumn(u);
  return (
    <View style={{ flex: 1 }} testID="screen-settings">
      <KeyboardRoom style={{ flex: 1 }} testID={testID}>
        <View style={column}>
          <Header {...header} />
        </View>
        <ScrollPage contentStyle={[column, { paddingTop: gap, paddingBottom: gap * 2 }]}>{children}</ScrollPage>
        {u.stacked && bar ? <KeyBar>{bar}</KeyBar> : null}
      </KeyboardRoom>
    </View>
  );
}

/** A phone form's main action at the bottom, on the keyboard when it shows: the page fill with a hairline top edge,
 *  clear of the home indicator; messages show above it. Inside a KeyboardRoom. */
export function KeyBar({ children }: { children: ReactNode }): ReactElement {
  const u = useUi();
  const insets = useSafeAreaInsets();
  useEffect(() => () => liftToasts(0), []);
  return (
    <View
      onLayout={(e) => liftToasts(e.nativeEvent.layout.height)}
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

/** A control at a row's end: room for the row's ring and its own, so the row's focus never runs over it. */
export const asideStyle = (u: Ui): ViewStyle => ({
  alignSelf: 'center',
  marginLeft: 2 * ringRoom(u) + u.size(8, 16),
  marginRight: u.size(16, 32),
});

/** The switch at the end of a row that opens something else. */
export function AsideSwitch({
  id,
  label,
  on,
  onPress,
}: {
  id: string;
  label: string;
  on: boolean;
  onPress(): void;
}): ReactElement {
  const u = useUi();
  return (
    <Focusable
      focusKey={id}
      testID={id}
      role="switch"
      checked={on}
      label={label}
      lift={false}
      style={{ ...asideStyle(u), minWidth: 44, minHeight: 44, justifyContent: 'center' }}
      onPress={onPress}
    >
      {(focused) => (
        <View>
          <Switch on={on} />
          <Ring u={u} radius={u.radius.pill} on={focused} />
        </View>
      )}
    </Focusable>
  );
}
