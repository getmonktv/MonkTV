// The kit's dialogs on Sheet and Dialog: a choice among options, a confirmation, a name to type, and the row of buttons
// they end with. Every screen uses these; none draws its own.
import { Children, useState, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { useStrings } from '../i18n';
import { shellStrings } from '../shell/strings';
import { Button } from './Button';
import { Line, lineStyles } from './Line';
import { ScrollPage } from './ScrollPage';
import { Dialog, Sheet, type OverlayProps } from './Sheet';
import { Text } from './Text';
import { TextField } from './TextField';
import { useUi, type Ui } from './theme';

export interface ChoiceOption {
  value: string;
  label: string;
}

/** A setting's line (its label, the current value as `shown`, a chevron) that opens a sheet of its options; `id` is its
 *  focus key and test id. */
export function ChoiceLine({
  label,
  shown,
  note,
  id,
  options,
  value,
  onPick,
}: {
  label: string;
  shown: string;
  note?: string;
  id: string;
  options: readonly ChoiceOption[];
  value: string;
  onPick(v: string): void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Line label={label} value={shown} note={note} chevron focusKey={id} testID={id} onPress={() => setOpen(true)} />
      {open ? (
        <ChoiceSheet title={label} options={options} value={value} onPick={onPick} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

/** Picks one option. The focus starts on the current one. */
function ChoiceSheet({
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
  const pitch = linePitch(useUi());
  return (
    <Sheet
      title={title}
      focusKey="settings-choice"
      initialFocus={`choice-${at}`}
      onClose={onClose}
      testID="settings-choice"
    >
      <ScrollPage fit peek={pitch}>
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
  const t = useStrings(shellStrings);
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
  saveLabel,
  onSave,
  onClose,
}: {
  id: string;
  title: string;
  label: string;
  name: string;
  /** The save button's word: Save by default. */
  saveLabel?: string;
  onSave(name: string): void;
  onClose(): void;
}): ReactElement {
  const t = useStrings(shellStrings);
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
        <Button primary label={saveLabel ?? t.save} focusKey={`${id}-save`} testID={`${id}-save`} onPress={save} />
        <Button label={t.cancel} focusKey={`${id}-cancel`} testID={`${id}-cancel`} onPress={onClose} />
      </Actions>
    </Dialog>
  );
}

/** A Line's height with its gap: a list of them steps by this. */
export const linePitch = (u: Ui): number => {
  const line = lineStyles(u).line;
  return line.minHeight + line.marginBottom;
};

/** A menu of Lines (a card's, a list's): a sheet on phones, a dialog elsewhere. Rows too many to fit scroll, cut through
 *  the middle of the last one shown, so a remote's user sees there is more before pressing Down. */
export function MenuOverlay(p: OverlayProps): ReactElement {
  const u = useUi();
  const pitch = linePitch(u);
  return u.stacked ? (
    <Sheet {...p}>
      <ScrollPage fit peek={pitch}>
        {p.children}
      </ScrollPage>
    </Sheet>
  ) : (
    <Dialog {...p} peek={pitch} />
  );
}
