// Small focusable primitives for the VOD screens: a button that works with norigin (TV) and with pointer/keyboard (web).
import { memo, useCallback, useState, type ReactNode } from 'react';
import { Pressable, Text, StyleSheet } from 'react-native';
import { useFocusable } from '../../focus';
import { colors } from '../movies/grid';

const st = StyleSheet.create({
  btn: { paddingHorizontal: 16, paddingVertical: 10, marginRight: 10, marginBottom: 8, borderRadius: 6, backgroundColor: colors.panel,
    borderWidth: 2, borderColor: 'transparent' },
  primary: { backgroundColor: '#2b4cd8' },
  active: { backgroundColor: '#2a3142' },
  focused: { borderColor: colors.focus },
  label: { color: colors.text, fontSize: 16 },
});

export interface FocusButtonProps {
  label: string;
  onPress(): void;
  testID?: string;
  focusKey?: string;
  primary?: boolean;
  active?: boolean;
  onFocus?(): void;
  children?: ReactNode;
}

export const FocusButton = memo(function FocusButton({ label, onPress, testID, focusKey, primary, active, onFocus, children }: FocusButtonProps) {
  const [focused, setFocused] = useState(false);
  const focus = useCallback(() => { setFocused(true); onFocus?.(); }, [onFocus]);
  const blur = useCallback(() => setFocused(false), []);
  const { ref } = useFocusable({ ...(focusKey ? { focusKey } : {}), onEnterPress: onPress, onFocus: focus, onBlur: blur });
  return (
    <Pressable ref={ref} testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} onFocus={focus} onBlur={blur}
      dataSet={{ active: active ? 1 : 0 }}
      style={[st.btn, primary ? st.primary : null, active ? st.active : null, focused ? st.focused : null]}>
      <Text style={st.label}>{label}</Text>
      {children}
    </Pressable>
  );
});
