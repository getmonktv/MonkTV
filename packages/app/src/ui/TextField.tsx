// A text field for a remote. The IME opens on OK, not on focus; while it is open the arrows move the caret (norigin's
// onArrowPress returns false) and Back closes the IME before anything else.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { TextInput, View, type TextInputInstance, type TextStyle } from 'react-native';
import { platform } from '../platform';
import { Ring, usePress } from './press';
import { color, themed, useUi, veil } from './theme';
import { Text } from './Text';

const styles = themed((u) => ({
  field: { marginBottom: u.stacked ? 12 : u.px(24), width: '100%' as const },
  box: { borderRadius: u.radius.panel, backgroundColor: color.stone, minHeight: u.button },
  input: {
    ...u.type.body,
    color: color.bone,
    minHeight: u.button,
    width: '100%' as const,
    borderRadius: u.radius.panel,
    paddingHorizontal: u.stacked ? 14 : u.px(24),
    // The ring is the focus; the browser draws none.
    ...({ outlineStyle: 'none' } as unknown as TextStyle),
  },
  label: { marginBottom: u.stacked ? 6 : u.px(10) },
  note: { marginTop: u.stacked ? 6 : u.px(10) },
}));

export interface TextFieldProps {
  label: string;
  value: string;
  onChangeText(v: string): void;
  placeholder?: string;
  secret?: boolean;
  keyboard?: 'default' | 'url' | 'numeric';
  /** Shown under the field, in ember. */
  error?: string;
  note?: string;
  focusKey?: string;
  testID?: string;
  onSubmit?(): void;
}

export function TextField(p: TextFieldProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const input = useRef<TextInputInstance>(null);
  const openRef = useRef(false);
  const [open, setOpen] = useState(false);
  const { ref, focused } = usePress({
    ...(p.focusKey ? { focusKey: p.focusKey } : {}),
    // OK opens the IME; while it is open OK is the IME's own "done".
    onPress: () => {
      if (!openRef.current) input.current?.focus();
    },
    onArrow: () => !openRef.current,
  });
  // Back closes the IME first: the newest key handler runs before the screen's and the shell's.
  useEffect(() => {
    if (!open) return undefined;
    return platform.onKey((e) => {
      if (e.key !== 'back') return false;
      if (e.type === 'down') input.current?.blur();
      return true;
    });
  }, [open]);
  const set = (v: boolean): void => {
    openRef.current = v;
    setOpen(v);
  };
  return (
    <View ref={ref} style={st.field}>
      <Text variant="caption" tone="ash" style={st.label}>
        {p.label}
      </Text>
      <View style={[st.box, open ? { backgroundColor: veil(0.1) } : null]}>
        <TextInput
          ref={input}
          testID={p.testID}
          accessibilityLabel={p.label}
          value={p.value}
          onChangeText={p.onChangeText}
          secureTextEntry={!!p.secret}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          placeholder={p.placeholder}
          placeholderTextColor={color.ash}
          keyboardType={p.keyboard === 'url' ? 'url' : p.keyboard === 'numeric' ? 'number-pad' : 'default'}
          // The focus engine never gives the input the system focus: the IME stays closed until OK.
          tabIndex={-1}
          style={st.input}
          onFocus={() => set(true)}
          onBlur={() => set(false)}
          onSubmitEditing={() => {
            input.current?.blur();
            p.onSubmit?.();
          }}
        />
        <Ring u={u} radius={u.radius.panel} on={focused || open} />
      </View>
      {p.error ? (
        <Text variant="caption" tone="ember" style={st.note}>
          {p.error}
        </Text>
      ) : p.note ? (
        <Text variant="caption" tone="ash" style={st.note}>
          {p.note}
        </Text>
      ) : null}
    </View>
  );
}
