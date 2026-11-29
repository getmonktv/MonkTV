// Shared UI primitives the shell needs, in the startup chunk (cards, pages and backdrops are in their own files). Plain
// RN components, so the same code renders through react-native-web on web/TV and React Native later.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { color } from './theme';

export function Banner(p: { tone: 'info' | 'warn' | 'error'; testID?: string; children: ReactNode }) {
  const dot = p.tone === 'error' ? color.danger : p.tone === 'warn' ? color.warn : color.accent;
  return (
    <View testID={p.testID} accessibilityRole="summary" style={[s.banner, { borderLeftColor: dot }]}>
      <Text style={s.bannerText}>{p.children}</Text>
    </View>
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
  banner: { paddingVertical: 8, paddingHorizontal: 16, backgroundColor: color.s2, borderLeftWidth: 6 },
  bannerText: { color: color.text, fontSize: 16 },
  full: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: color.bg, padding: 24 },
  fullTitle: { color: color.text, fontSize: 28, fontWeight: '800', textAlign: 'center' },
  fullDetail: { color: color.text2, fontSize: 18, marginTop: 12, textAlign: 'center' },
});
