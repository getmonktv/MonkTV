// Styles of the Live screen (and the shared overlay look the Player/Guide reuse). Fixed sizes: getFixedItemSize relies on them.
import { StyleSheet } from 'react-native';

export const C = {
  bg: '#0b0d12', pane: '#12151c', focus: '#2b6cff', text: '#e8ebf2', dim: '#8d95a8', bar: '#2a2f3b', accent: '#f0b429',
} as const;

export const styles = StyleSheet.create({
  // Transparent: in "OK previews first" mode the persistent player layer shows through the preview box (App.tsx stacks
  // it below the screens; the app root carries the same background colour).
  root: { flex: 1, flexDirection: 'row', backgroundColor: 'transparent' },
  rail: { width: 280, backgroundColor: C.pane },
  list: { flex: 1 },
  preview: { width: 420, padding: 16, backgroundColor: C.pane },
  previewOpen: { backgroundColor: 'transparent' },
  previewVideo: { width: '100%', aspectRatio: 16 / 9, backgroundColor: 'transparent', borderWidth: 1, borderColor: C.bar },
  pinPane: { padding: 24 },
  keypad: { flexDirection: 'row', flexWrap: 'wrap', width: 3 * 72, marginTop: 16 },
  pinKey: { width: 64, height: 48, margin: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: C.pane, borderRadius: 6 },
  railItem: { height: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  railFocused: { backgroundColor: C.focus },
  railSelected: { borderLeftWidth: 4, borderLeftColor: C.accent },
  railText: { color: C.text, fontSize: 16, flex: 1 },
  railCount: { color: C.dim, fontSize: 14, marginLeft: 8 },
  row: { height: 64, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  rowFocused: { backgroundColor: C.focus },
  num: { width: 56, color: C.dim, fontSize: 16, textAlign: 'right', marginRight: 12 },
  logo: { width: 64, height: 40, marginRight: 12 },
  logoPh: { backgroundColor: C.bar, alignItems: 'center', justifyContent: 'center', borderRadius: 4 },
  logoText: { color: C.text, fontSize: 14, fontWeight: '700' },
  rowBody: { flex: 1 },
  name: { color: C.text, fontSize: 17 },
  now: { color: C.dim, fontSize: 14 },
  bar: { height: 3, backgroundColor: C.bar, marginTop: 4 },
  barFill: { height: 3, backgroundColor: C.accent },
  header: { height: 40, justifyContent: 'flex-end', paddingHorizontal: 16, paddingBottom: 6 },
  headerText: { color: C.accent, fontSize: 14, fontWeight: '700', textTransform: 'uppercase' },
  overlay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)' },
  dialog: { minWidth: 360, maxWidth: 640, padding: 24, backgroundColor: C.pane, borderRadius: 8 },
  dialogTitle: { color: C.text, fontSize: 20, marginBottom: 12 },
  option: { height: 48, paddingHorizontal: 16, justifyContent: 'center' },
  optionText: { color: C.text, fontSize: 17 },
  numberBox: { position: 'absolute', right: 32, top: 32, padding: 16, backgroundColor: C.pane, borderRadius: 8, minWidth: 220 },
  numberDigits: { color: C.text, fontSize: 40, fontWeight: '700' },
  numberName: { color: C.dim, fontSize: 16 },
  title: { color: C.text, fontSize: 22, marginTop: 12 },
  sub: { color: C.dim, fontSize: 15, marginTop: 4 },
  empty: { color: C.dim, fontSize: 16, padding: 24 },
});
