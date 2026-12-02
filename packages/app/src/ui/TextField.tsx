// A text field for a remote and for touch. With a remote the IME opens on OK, not on focus; while it is open the arrows
// move the caret (norigin's onArrowPress returns false) and Back closes the IME before anything else. On touch it can
// open the keyboard with its page (`autoFocus`), and Return moves to the next field or submits. A secret has an eye that
// shows it.
import { useContext, useImperativeHandle, useRef, useState, type ReactElement, type Ref } from 'react';
import { TextInput, View, type TextInputInstance, type TextStyle } from 'react-native';
import { useKey } from '../nav/keys';
import { useStrings } from '../i18n';
import { shellStrings } from '../shell/strings';
import { IconButton } from './IconButton';
import { RevealContext, Ring, usePress, type Measurable } from './press';
import { color, themed, useUi, veil } from './theme';
import { Text } from './Text';

const styles = themed((u) => ({
  field: { marginBottom: u.stacked ? 12 : u.px(24), width: '100%' as const },
  box: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: u.radius.panel,
    backgroundColor: color.stone,
    minHeight: u.button,
  },
  input: {
    ...u.type.body,
    color: color.bone,
    minHeight: u.button,
    flex: 1,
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
  /** The label goes to screen readers only (a search field, whose placeholder says what it is). */
  hideLabel?: boolean;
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
  /** Opens the keyboard with the page, on touch (never on a TV: the IME opens on OK). */
  autoFocus?: boolean;
  returnKeyType?: 'next' | 'go' | 'done';
  /** Return moves here (the next field's `focus`) instead of submitting. */
  nextFocus?(): void;
  ref?: Ref<TextFieldHandle>;
}

export interface TextFieldHandle {
  /** Opens the keyboard on this field. */
  focus(): void;
}

export function TextField(p: TextFieldProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const t = useStrings(shellStrings);
  const reveal = useContext(RevealContext);
  const input = useRef<TextInputInstance>(null);
  const openRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(false);
  useImperativeHandle(p.ref, () => ({ focus: () => input.current?.focus() }), []);
  const { ref, focused } = usePress({
    ...(p.focusKey ? { focusKey: p.focusKey } : {}),
    // OK opens the IME; while it is open OK is the IME's own "done".
    onPress: () => {
      if (!openRef.current) input.current?.focus();
    },
    onArrow: () => !openRef.current,
  });
  // Back closes the IME first: the newest key handler runs before the screen's and the shell's.
  useKey((e) => {
    if (e.key !== 'back') return false;
    if (e.type === 'down') input.current?.blur();
    return true;
  }, open);
  const set = (v: boolean): void => {
    openRef.current = v;
    setOpen(v);
  };
  return (
    <View ref={ref} style={st.field}>
      {p.hideLabel ? null : (
        <Text variant="caption" tone="ash" style={st.label}>
          {p.label}
        </Text>
      )}
      <View style={[st.box, open ? { backgroundColor: veil(0.1) } : null]}>
        <TextInput
          ref={input}
          testID={p.testID}
          accessibilityLabel={p.label}
          value={p.value}
          onChangeText={p.onChangeText}
          secureTextEntry={!!p.secret && !shown}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          placeholder={p.placeholder}
          placeholderTextColor={color.ash}
          keyboardAppearance={color.dark ? 'dark' : 'light'}
          keyboardType={p.keyboard === 'url' ? 'url' : p.keyboard === 'numeric' ? 'number-pad' : 'default'}
          // The focus engine never gives the input the system focus: the IME stays closed until OK.
          tabIndex={-1}
          autoFocus={!!p.autoFocus && !u.tv}
          {...(p.returnKeyType ? { returnKeyType: p.returnKeyType } : {})}
          {...(p.nextFocus ? { submitBehavior: 'submit' as const } : {})}
          style={st.input}
          onFocus={() => {
            set(true);
            // A field reached by touch or by Return comes into view too, not only one the remote focuses.
            const node = ref.current as Measurable | null;
            if (reveal && node) reveal(node);
          }}
          onBlur={() => set(false)}
          onSubmitEditing={() => {
            if (p.nextFocus) {
              p.nextFocus();
              return;
            }
            input.current?.blur();
            p.onSubmit?.();
          }}
        />
        {p.secret ? (
          <IconButton
            icon={shown ? 'eye-off' : 'eye'}
            label={shown ? t.hidePassword : t.showPassword}
            onPress={() => setShown(!shown)}
            {...(p.testID ? { testID: `${p.testID}-eye` } : {})}
            {...(p.focusKey ? { focusKey: `${p.focusKey}-eye` } : {})}
            on={shown}
            size={u.stacked ? u.button : u.px(52)}
          />
        ) : null}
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
