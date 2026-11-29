// Styles of the Guide (design B's layout, design A's colours). Every height is fixed: getFixedItemSize relies on the rows,
// and the band keeps its size whatever the focused programme is. Focus changes colours only. Margins, no flex gap (Chrome 68).
import { StyleSheet } from 'react-native';
import { color, themed, type Ui } from '../../ui/theme';

/** Row height with the space below it. */
export const rowHeight = (u: Ui): number => (u.stacked ? 76 : u.px(80));
export const headerHeight = (u: Ui): number => (u.stacked ? 40 : u.px(56));
export const groupHeight = (u: Ui): number => (u.stacked ? 52 : u.px(68));
/** The channel column, with the space after it. */
export const channelWidth = (u: Ui): number => u.px(440);
export const logoSize = (u: Ui): { width: number; height: number } => (u.stacked ? { width: 64, height: 40 } : { width: u.px(96), height: u.px(54) });
export const bandLogo = (u: Ui): { width: number; height: number } => ({ width: u.px(288), height: u.px(162) });

export const styles = themed((u) => {
  const gap = u.stacked ? 8 : u.px(6);
  const tools = u.stacked ? 48 : u.px(56);
  const space = u.stacked ? 8 : u.px(16);
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: color.bg },
    body: { flex: 1, paddingLeft: u.gutter, paddingRight: u.gutter },
    empty: { ...u.type.body, color: color.text2, paddingVertical: space },
    emptyScreen: { ...u.type.body, color: color.text2, padding: u.gutter },

    // focused programme
    band: { flexDirection: 'row', alignItems: 'center', height: u.px(210), overflow: 'hidden' },
    bandText: { flex: 1, minWidth: 0, marginLeft: u.px(32) },
    channel: { ...u.type.meta, color: color.text2 },
    heading: { ...u.type.h1, color: color.text },
    line: { flexDirection: 'row', alignItems: 'center', height: u.type.body.lineHeight, marginBottom: u.px(14) },
    times: { ...u.type.body, color: color.text, fontVariant: ['tabular-nums'] },
    progress: { width: u.px(320), marginLeft: u.px(24) },
    hints: { flexDirection: 'row', alignItems: 'center', height: u.px(36) },
    keycap: { flexDirection: 'row', alignItems: 'center', height: u.px(36), backgroundColor: color.s3, borderRadius: u.px(8), paddingHorizontal: u.px(12) },
    keycapText: { ...u.type.label, color: color.text },
    keyGap: { width: u.px(12) },
    hint: { ...u.type.meta, color: color.text2, marginLeft: u.px(10), marginRight: u.px(32) },

    // day, now, group
    tools: { flexDirection: 'row', alignItems: 'center', height: tools, marginTop: u.stacked ? 8 : 0, marginBottom: u.stacked ? 8 : u.px(10) },
    toolsTop: { marginTop: space },
    day: { ...u.type.title, color: color.text, marginRight: u.px(24) },
    tool: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: tools, minWidth: tools, paddingHorizontal: u.stacked ? 14 : u.px(26), marginRight: space,
      borderRadius: 999, backgroundColor: color.s2,
    },
    toolGroup: { flexShrink: 1, minWidth: 0, maxWidth: u.stacked ? undefined : u.px(720) },
    hover: { backgroundColor: color.s3 },
    focused: { backgroundColor: color.focus },
    toolText: { ...u.type.title, color: color.text, flexShrink: 1 },
    toolDim: { ...u.type.title, color: color.text2, marginRight: u.px(12) },
    onFocus: { color: color.onFocus },
    onFocus2: { color: color.onFocus2 },
    // triangles drawn with borders: old TV fonts miss the arrow glyphs
    tri: { width: 0, height: 0, borderStyle: 'solid', borderColor: 'transparent', borderWidth: u.stacked ? 6 : u.px(10) },
    triDown: { borderTopColor: color.text2, borderBottomWidth: 0, marginLeft: u.stacked ? 8 : u.px(14) },
    triLeft: { borderRightColor: color.text, borderLeftWidth: 0 },
    triRight: { borderLeftColor: color.text, borderRightWidth: 0 },
    phoneTime: { flex: 1, alignItems: 'center', minWidth: 0 },
    phoneTimeText: { ...u.type.title, color: color.text, fontVariant: ['tabular-nums'] },

    // ruler
    ruler: { flexDirection: 'row', alignItems: 'center', height: u.px(48) },
    rulerDay: { ...u.type.meta, color: color.text2, width: channelWidth(u) },
    rulerTrack: { flex: 1, height: u.px(48) },
    tick: { position: 'absolute', top: u.px(6), bottom: u.px(6), borderLeftWidth: Math.max(1, u.px(2)), borderLeftColor: color.line, paddingLeft: u.px(12), justifyContent: 'center' },
    tickText: { ...u.type.meta, color: color.text2, fontVariant: ['tabular-nums'] },
    nowChip: { position: 'absolute', bottom: u.px(4), zIndex: 1, paddingHorizontal: u.px(10), paddingVertical: u.px(4), borderRadius: u.px(8), backgroundColor: color.accent, transform: [{ translateX: '-50%' }] },
    nowChipText: { ...u.type.label, color: color.onFocus, fontVariant: ['tabular-nums'] },
    lineTrack: { position: 'absolute', left: channelWidth(u), right: 0, top: 0, bottom: 0, pointerEvents: 'none' },
    nowLine: { position: 'absolute', top: 0, bottom: 0, width: Math.max(2, u.px(3)), marginLeft: -Math.max(1, u.px(1.5)), backgroundColor: color.accent },

    // rows
    rows: { flex: 1, minHeight: 0 },
    row: { flexDirection: 'row', height: rowHeight(u), paddingBottom: gap },
    header: { height: headerHeight(u), justifyContent: 'flex-end', paddingBottom: space / 2 },
    headerText: { ...u.type.meta, color: color.text2 },
    name: { flexDirection: 'row', alignItems: 'center', width: channelWidth(u), paddingRight: u.px(20) },
    num: { ...u.type.meta, color: color.text2, width: u.px(76), marginRight: u.px(16), textAlign: 'right', fontVariant: ['tabular-nums'] },
    nameText: { ...u.type.title, color: color.text, flex: 1, minWidth: 0, marginLeft: u.stacked ? 0 : u.px(16) },
    playing: { color: color.accent },
    track: { flex: 1 },
    cell: { position: 'absolute', top: 0, bottom: 0, marginRight: gap, paddingHorizontal: u.px(14), justifyContent: 'center', borderRadius: u.px(8), backgroundColor: color.s2, overflow: 'hidden' },
    cellShort: { paddingHorizontal: u.px(6) },
    cellNow: { backgroundColor: color.s3 },
    cellPast: { backgroundColor: color.s1 },
    cellTitle: { ...u.type.body, lineHeight: Math.round(u.type.body.fontSize * 1.25), fontWeight: '600', color: color.text },
    cellTime: { ...u.type.meta, fontWeight: '400', color: color.text2, fontVariant: ['tabular-nums'] },
    dim: { color: color.text3 },

    // phone: one card per channel with the programme at the selected time and the next one
    card: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, borderRadius: u.radius.card, backgroundColor: color.s2 },
    cardText: { flex: 1, minWidth: 0, marginLeft: 12 },
    cardName: { ...u.type.meta, color: color.text2 },
    cardTitle: { ...u.type.title, color: color.text },
    cardNext: { ...u.type.meta, color: color.text3 },

    // group list
    shade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 2, backgroundColor: 'rgba(8,9,10,.6)' },
    panel: {
      position: 'absolute', left: 0, top: 0, bottom: 0, zIndex: 3, width: u.stacked ? '100%' : u.gutter + u.px(620), paddingLeft: u.stacked ? u.gutter : u.gutter - u.px(24),
      paddingRight: u.stacked ? u.gutter : u.px(24), backgroundColor: color.s1,
    },
    panelTitle: { ...u.type.h2, color: color.text, paddingLeft: u.stacked ? 14 : u.px(24), paddingTop: space, paddingBottom: space },
    group: { flexDirection: 'row', alignItems: 'center', height: groupHeight(u), paddingHorizontal: u.stacked ? 14 : u.px(24), borderRadius: u.px(12) },
    groupBar: { position: 'absolute', left: 0, top: u.px(14), bottom: u.px(14), width: Math.max(3, u.px(6)), borderRadius: 3, backgroundColor: color.accent },
    groupText: { ...u.type.title, fontWeight: '400', color: color.text2, flex: 1, minWidth: 0 },
    groupSelected: { fontWeight: '700', color: color.text },
    groupCount: { ...u.type.meta, color: color.text3, marginLeft: space, fontVariant: ['tabular-nums'] },
  });
});
