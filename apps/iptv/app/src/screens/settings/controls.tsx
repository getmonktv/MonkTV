// Remote-friendly controls shared by Settings and Onboarding (DESIGN §5.4, §5.15). Every control is a norigin focusable
// (through src/focus); OK presses it. TextField implements the TV text-input rules: the IME opens on OK (not on focus),
// Back closes the IME before anything else, and spatial navigation is suspended while it is open (norigin's documented
// `onArrowPress` returning false), so arrows move the caret instead of the focus.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { FocusContext, useFocusable } from '../../focus';
import type { KeyAction } from '../../contracts';
import { useServices } from '../../services';

export const colors = {
  bg: '#0d1117', panel: '#161b22', text: '#e6edf3', dim: '#9da7b3', focus: '#58a6ff', ok: '#3fb950', warn: '#d29922', err: '#f85149', line: '#30363d',
};

/** A focus container: children navigate inside it, the last focused child is restored. `autoFocus` focuses it on mount. */
export function FocusGroup(p: { children: ReactNode; focusKey?: string; autoFocus?: boolean; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { ref, focusKey, focusSelf } = useFocusable({ trackChildren: true, saveLastFocusedChild: true, ...(p.focusKey ? { focusKey: p.focusKey } : {}) });
  useEffect(() => { if (p.autoFocus) focusSelf(); }, [p.autoFocus, focusSelf]);
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref} style={p.style} {...(p.testID ? { testID: p.testID } : {})}>{p.children}</View>
    </FocusContext.Provider>
  );
}

export function Button(p: { label: string; onPress: () => void; testID?: string; disabled?: boolean; tone?: 'normal' | 'danger' | 'primary'; selected?: boolean; role?: 'button' | 'switch' | 'tab'; checked?: boolean }) {
  const { ref, focused } = useFocusable({ focusable: !p.disabled, onEnterPress: () => { if (!p.disabled) p.onPress(); } });
  const tone = p.tone === 'danger' ? colors.err : p.tone === 'primary' ? colors.focus : colors.line;
  return (
    <Pressable
      ref={ref}
      onPress={p.disabled ? undefined : p.onPress}
      disabled={!!p.disabled}
      accessibilityRole={p.role || 'button'}
      accessibilityLabel={p.label}
      {...(p.checked !== undefined ? { 'aria-checked': p.checked } : {})}
      {...(p.selected !== undefined ? { 'aria-selected': p.selected } : {})}
      {...(p.testID ? { testID: p.testID } : {})}
      style={[styles.button, { borderColor: focused ? colors.focus : tone }, p.selected ? styles.selected : null, p.disabled ? styles.disabled : null, focused ? styles.focused : null]}
    >
      <Text style={styles.buttonText}>{p.label}</Text>
    </Pressable>
  );
}

export function Toggle(p: { label: string; value: boolean; onChange: (v: boolean) => void; testID?: string; onText: string; offText: string; disabled?: boolean }) {
  return <Button role="switch" checked={p.value} label={`${p.label}: ${p.value ? p.onText : p.offText}`} onPress={() => p.onChange(!p.value)} {...(p.testID ? { testID: p.testID } : {})} {...(p.disabled ? { disabled: true } : {})} />;
}

/** A select for a D-pad: OK cycles through the options. */
export function Choice(p: { label: string; value: string; options: readonly string[]; display?: (v: string) => string; onChange: (v: string) => void; testID?: string; disabled?: boolean }) {
  const show = p.display || ((v: string) => v);
  const next = () => { const i = p.options.indexOf(p.value); p.onChange(p.options[(i + 1) % p.options.length] ?? p.value); };
  return <Button label={`${p.label}: ${show(p.value)}`} onPress={next} {...(p.testID ? { testID: p.testID } : {})} {...(p.disabled ? { disabled: true } : {})} />;
}

/** What a key does while the IME is open: Backspace edits text (it is also "Back" on web), Back/Escape closes the IME. */
export function imeKey(key: string | undefined, action: KeyAction | undefined): 'close' | 'pass' {
  if (key === 'Backspace') return 'pass';
  if (action === 'back' || key === 'Escape') return 'close';
  return 'pass';
}

export interface TextFieldProps {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  testID?: string;
  secret?: boolean;
  disabled?: boolean;
  /** Shown under a disabled field. */
  note?: string;
  error?: string;
  placeholder?: string;
  keyboard?: 'default' | 'url' | 'numeric';
  onSubmit?: () => void;
}

export function TextField(p: TextFieldProps) {
  const { keys } = useServices();
  const input = useRef<TextInput>(null);
  const imeOpen = useRef(false);
  const [ime, setIme] = useState(false);
  const open = (v: boolean) => { imeOpen.current = v; setIme(v); };
  const { ref, focused } = useFocusable({
    focusable: !p.disabled,
    // OK opens the IME; while it is open, OK (Enter) is the IME's own "done" and arrows stay inside the field.
    onEnterPress: () => { if (!imeOpen.current && input.current) input.current.focus(); },
    onArrowPress: () => !imeOpen.current,
  });
  const id = p.testID || `field-${p.label}`;
  return (
    <View ref={ref} style={[styles.field, focused || ime ? styles.fieldFocused : null]}>
      <Text style={styles.label}>{p.label}</Text>
      <TextInput
        ref={input}
        testID={id}
        accessibilityLabel={p.label}
        value={p.value}
        editable={!p.disabled}
        secureTextEntry={!!p.secret}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        {...(p.placeholder ? { placeholder: p.placeholder } : {})}
        placeholderTextColor={colors.dim}
        keyboardType={p.keyboard === 'url' ? 'url' : p.keyboard === 'numeric' ? 'number-pad' : 'default'}
        // The focus engine never moves DOM focus into the input: tabIndex -1 keeps the IME closed until OK.
        tabIndex={-1}
        aria-invalid={!!p.error}
        {...(p.disabled ? { 'aria-disabled': true } : {})}
        style={[styles.input, p.disabled ? styles.disabled : null]}
        onChangeText={p.onChangeText}
        onFocus={() => open(true)}
        onBlur={() => open(false)}
        onSubmitEditing={() => { if (input.current) input.current.blur(); if (p.onSubmit) p.onSubmit(); }}
        onKeyPress={(e) => {
          const ne = e.nativeEvent;
          if (imeKey(ne.key, keys.action({ key: ne.key, ...(ne.keyCode !== undefined ? { keyCode: ne.keyCode } : {}) })) === 'close') {
            // Back closes the IME first and goes no further (the shell's Back ladder never sees it).
            e.preventDefault();
            e.stopPropagation();
            if (input.current) input.current.blur();
          }
        }}
      />
      {p.note ? <Text style={styles.note} testID={`${id}-note`}>{p.note}</Text> : null}
      {p.error ? <Text style={styles.error} testID={`${id}-error`}>{p.error}</Text> : null}
    </View>
  );
}

export function Heading(p: { children: ReactNode; testID?: string }) {
  return <Text accessibilityRole="header" style={styles.heading} {...(p.testID ? { testID: p.testID } : {})}>{p.children}</Text>;
}

export function Para(p: { children: ReactNode; tone?: 'dim' | 'ok' | 'warn' | 'err'; testID?: string }) {
  const color = p.tone === 'ok' ? colors.ok : p.tone === 'warn' ? colors.warn : p.tone === 'err' ? colors.err : p.tone === 'dim' ? colors.dim : colors.text;
  return <Text style={[styles.para, { color }]} {...(p.testID ? { testID: p.testID } : {})}>{p.children}</Text>;
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: 32, flexDirection: 'column' },
  // No flex `gap`: Chromium 68 (Tizen/webOS floor) lacks it; spacing comes from margins.
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  col: { flexDirection: 'column' },
  panel: { backgroundColor: colors.panel, borderRadius: 8, padding: 16, marginBottom: 12 },
  button: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 6, borderWidth: 2, backgroundColor: colors.panel, marginRight: 8, marginBottom: 8 },
  buttonText: { color: colors.text, fontSize: 18 },
  focused: { transform: [{ scale: 1.04 }] },
  selected: { backgroundColor: '#1f6feb' },
  disabled: { opacity: 0.45 },
  field: { borderWidth: 2, borderColor: 'transparent', borderRadius: 6, padding: 6, marginBottom: 8 },
  fieldFocused: { borderColor: colors.focus },
  label: { color: colors.dim, fontSize: 16, marginBottom: 4 },
  input: { color: colors.text, fontSize: 20, borderWidth: 1, borderColor: colors.line, borderRadius: 4, paddingVertical: 8, paddingHorizontal: 10, minWidth: 420 },
  note: { color: colors.dim, fontSize: 15, marginTop: 4 },
  error: { color: colors.err, fontSize: 15, marginTop: 4 },
  heading: { color: colors.text, fontSize: 26, fontWeight: '600', marginBottom: 12 },
  para: { fontSize: 18, marginBottom: 6 },
});
