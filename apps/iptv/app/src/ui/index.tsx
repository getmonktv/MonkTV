// Shared UI primitives the shell needs (screens use RNW + @legendapp/list directly). Plain RN components, so the same
// code renders through react-native-web on web/TV and React Native later.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusable } from '../focus';

export const colors = { bg: '#0b0d12', panel: '#161a22', text: '#e8ebf1', dim: '#9aa3b2', accent: '#4f8cff', warn: '#e0a526', error: '#e0524f' };

export function Banner(p: { tone: 'info' | 'warn' | 'error'; testID?: string; children: ReactNode }) {
  const bg = p.tone === 'error' ? colors.error : p.tone === 'warn' ? colors.warn : colors.accent;
  return (
    <View testID={p.testID} accessibilityRole="summary" style={[s.banner, { backgroundColor: bg }]}>
      <Text style={s.bannerText}>{p.children}</Text>
    </View>
  );
}

/** A focusable pill (source switcher, small actions). */
export function Pill(p: { label: string; onPress(): void; testID?: string; focusKey?: string }) {
  const { ref, focused } = useFocusable(p.focusKey ? { focusKey: p.focusKey, onEnterPress: p.onPress } : { onEnterPress: p.onPress });
  return (
    <Pressable ref={ref as never} testID={p.testID} accessibilityRole="button" accessibilityLabel={p.label} onPress={p.onPress}
      style={[s.pill, focused ? s.pillFocused : null]}>
      <Text style={s.pillText} numberOfLines={1}>{p.label}</Text>
    </Pressable>
  );
}

export function FullScreenMessage(p: { title: string; detail?: string; testID?: string }) {
  return (
    <View testID={p.testID} style={s.full}>
      <Text style={s.fullTitle}>{p.title}</Text>
      {p.detail ? <Text style={s.fullDetail}>{p.detail}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  banner: { paddingVertical: 6, paddingHorizontal: 16 },
  bannerText: { color: '#fff', fontSize: 16 },
  pill: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 16, backgroundColor: colors.panel, borderWidth: 2, borderColor: 'transparent' },
  pillFocused: { borderColor: colors.accent },
  pillText: { color: colors.text, fontSize: 16 },
  full: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  fullTitle: { color: colors.text, fontSize: 28 },
  fullDetail: { color: colors.dim, fontSize: 18, marginTop: 12 },
});
