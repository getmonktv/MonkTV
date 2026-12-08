// Settings pieces: a pushed page (header and its scrolling column), a full-screen form, a section caption, a choice sheet, a row of
// actions, a confirmation and a name dialog. Lines, buttons and fields come from ui; everything is a norigin focusable through ui/press.
import { Children, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { KeyboardAvoidingView, Linking, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { platform } from '../../platform';
import { config } from '../../config';
import { useStrings } from '../../i18n';
import {
  Button,
  Dialog,
  Header,
  Line,
  ScrollPage,
  Sheet,
  Text,
  TextField,
  color,
  lineStyles,
  setFocus,
  useUi,
  type HeaderProps,
} from '../../ui';
import { strings as playerStrings } from '../player/strings';
import { strings } from './strings';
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

/** A caption over a group of lines ("GUIDE"), and `note`, one short line under it on what applies to all of them. */
export function Section({ label, note, testID }: { label: string; note?: string; testID?: string }): ReactElement {
  const u = useUi();
  const caption = (
    <Text
      variant="label"
      tone="ash"
      numberOfLines={1}
      testID={testID}
      style={{
        marginTop: u.size(16, 32),
        marginBottom: note ? u.size(2, 4) : u.size(8, 14),
        marginLeft: u.size(4, 8),
      }}
    >
      {label}
    </Text>
  );
  if (!note) return caption;
  return (
    <>
      {caption}
      <Text
        variant="caption"
        tone="ash"
        testID={testID && `${testID}-note`}
        style={{ marginBottom: u.size(8, 14), marginHorizontal: u.size(4, 8) }}
      >
        {note}
      </Text>
    </>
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

/** Asks before a change that cannot be undone; the focus starts on Cancel. Its action is a primary, never red: its words
 *  say what is lost (docs/design.md › Danger). Test ids `{id}-dialog`, `-confirm`, `-cancel`. */
export function Confirm({
  id,
  title,
  body,
  confirm,
  onConfirm,
  onClose,
}: {
  id: string;
  title: string;
  body?: string;
  confirm: string;
  onConfirm(): void;
  onClose(): void;
}): ReactElement {
  const t = useStrings(strings);
  return (
    <Dialog
      title={title}
      focusKey={`${id}-dialog`}
      initialFocus={`${id}-cancel`}
      onClose={onClose}
      testID={`${id}-dialog`}
    >
      {body ? (
        <Text variant="body" tone="ash">
          {body}
        </Text>
      ) : null}
      <Actions top>
        <Button
          primary
          label={confirm}
          focusKey={`${id}-confirm`}
          testID={`${id}-confirm`}
          onPress={() => {
            onClose();
            onConfirm();
          }}
        />
        <Button label={t.cancel} focusKey={`${id}-cancel`} testID={`${id}-cancel`} onPress={onClose} />
      </Actions>
    </Dialog>
  );
}

/** A name to type (trimmed; an empty one is not saved). Test ids `{id}-dialog`, `-input`, `-save`, `-cancel`. */
export function NameDialog({
  id,
  title,
  label,
  name,
  onSave,
  onClose,
}: {
  id: string;
  title: string;
  label: string;
  name: string;
  onSave(name: string): void;
  onClose(): void;
}): ReactElement {
  const t = useStrings(strings);
  const [value, setValue] = useState(name);
  const save = (): void => {
    const v = value.trim();
    if (!v) return;
    onSave(v);
    onClose();
  };
  return (
    <Dialog title={title} focusKey={`${id}-dialog`} onClose={onClose} testID={`${id}-dialog`}>
      <TextField
        label={label}
        value={value}
        onChangeText={setValue}
        autoFocus
        focusKey={`${id}-input`}
        testID={`${id}-input`}
        then={`${id}-save`}
      />
      <Actions>
        <Button primary label={t.save} focusKey={`${id}-save`} testID={`${id}-save`} onPress={save} />
        <Button label={t.cancel} focusKey={`${id}-cancel`} testID={`${id}-cancel`} onPress={onClose} />
      </Actions>
    </Dialog>
  );
}
