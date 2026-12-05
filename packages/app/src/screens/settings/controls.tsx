// Settings pieces: a pushed page (header and its scrolling column), a section caption, a choice sheet and a row of
// actions. Lines, buttons and fields come from ui; everything is a norigin focusable through ui/press.
import { Children, useEffect, type ReactElement, type ReactNode } from 'react';
import { Linking, View } from 'react-native';
import { config } from '../../config';
import { useStrings } from '../../i18n';
import { Button, Header, Line, ScrollPage, Sheet, Text, lineStyles, setFocus, useUi, type HeaderProps } from '../../ui';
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
            contentStyle={[column, { paddingTop: u.stacked ? 8 : u.px(16), paddingBottom: frame.bottom + 24 }]}
          >
            {children}
          </ScrollPage>
        )}
      </View>
    </View>
  );
}

/** A caption over a group of lines ("GUIDE"). */
export function Section({ label, testID }: { label: string; testID?: string }): ReactElement {
  const u = useUi();
  return (
    <Text
      variant="label"
      tone="ash"
      numberOfLines={1}
      testID={testID}
      style={{
        marginTop: u.stacked ? 16 : u.px(32),
        marginBottom: u.stacked ? 8 : u.px(14),
        marginLeft: u.stacked ? 4 : u.px(8),
      }}
    >
      {label}
    </Text>
  );
}

export interface ChoiceOption {
  value: string;
  label: string;
}

/** Picks one option. The focus starts on the current one. */
export function ChoiceSheet({
  title,
  options,
  value,
  onPick,
  onClose,
}: {
  title: string;
  options: readonly ChoiceOption[];
  value: string;
  onPick(v: string): void;
  onClose(): void;
}): ReactElement {
  const at = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  // After the sheet focused its first option.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      void setFocus(`choice-${at}`);
    });
    return () => cancelAnimationFrame(raf);
  }, [at]);
  return (
    <Sheet title={title} focusKey="settings-choice" onClose={onClose} testID="settings-choice">
      <ScrollPage fit>
        {options.map((o, i) => (
          <Line
            key={o.value}
            label={o.label}
            selected={o.value === value}
            focusKey={`choice-${i}`}
            testID={`choice-${o.value || 'device'}`}
            onPress={() => {
              onPick(o.value);
              onClose();
            }}
          />
        ))}
      </ScrollPage>
    </Sheet>
  );
}

/** Children in a row with the controls' spacing (no flex gap: Chromium 68 lacks it). `stack`: one under the other, full
 *  width (a phone's dialog). */
export function Actions({
  children,
  top,
  stack,
}: {
  children: ReactNode;
  top?: boolean;
  stack?: boolean;
}): ReactElement {
  const u = useUi();
  const gap = lineStyles(u).gap;
  return (
    <View
      style={
        stack
          ? { marginTop: top ? gap * 2 : 0 }
          : { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: top ? gap : 0 }
      }
    >
      {Children.map(children, (c) =>
        c ? <View style={stack ? { marginBottom: gap } : { marginRight: gap, marginBottom: gap }}>{c}</View> : null,
      )}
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
