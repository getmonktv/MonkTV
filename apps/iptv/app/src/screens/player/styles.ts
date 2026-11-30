// Player styles (design A, pkg-design/w4/ui-A/TOKENS.md): text and round buttons on two static gradients over the video,
// never a boxed panel; the lists are side sheets. Nothing but the scale of the focused button animates (none on tv-low).
import { StyleSheet } from 'react-native';
import { color, themed, type Ui } from '../../ui/theme';
import { noOutline, textShadow } from '../../ui/css';

/** A round button (icon 34 of 80 px). */
export const roundSize = (u: Ui): number => (u.stacked ? 48 : Math.max(44, u.px(80)));
export const iconSize = (u: Ui): number => (u.stacked ? 22 : Math.max(20, u.px(34)));
/** One line of a sheet. */
export const optionHeight = (u: Ui): number => (u.stacked ? 52 : Math.max(44, u.px(80)));
export const plateSize = (u: Ui): { width: number; height: number } => (u.stacked ? { width: 72, height: 40 } : { width: u.px(136), height: u.px(76) });

const SHADOW = textShadow(1, 6);

export const styles = themed((u) => {
  const padX = u.gutter, padY = u.stacked ? 12 : u.px(54);
  const top = u.stacked ? 120 : u.px(300), bottom = u.stacked ? 260 : u.px(600);
  const round = roundSize(u);
  // An upright phone: seven buttons fit in one row, and the chips under the name may take two lines.
  const narrow = u.stacked && u.width < 480;
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent', overflow: 'hidden', ...noOutline },
    // ── HUD ──
    hud: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, flexDirection: 'column' },
    hudShade: {
      backgroundImage: [
        `linear-gradient(180deg, rgba(0,0,0,.78) 0px, rgba(0,0,0,.35) ${Math.round(top * 0.55)}px, rgba(0,0,0,0) ${top}px)`,
        `linear-gradient(0deg, rgba(0,0,0,.94) 0px, rgba(0,0,0,.82) ${Math.round(bottom * 0.4)}px, rgba(0,0,0,.35) ${Math.round(bottom * 0.75)}px, rgba(0,0,0,0) ${bottom}px)`,
      ].join(', '),
    },
    top: { flexDirection: 'row', alignItems: 'center', paddingLeft: padX, paddingRight: padX, paddingTop: padY },
    back: { marginRight: u.stacked ? 10 : u.px(20) },
    plate: { marginRight: u.stacked ? 10 : u.px(20) },
    names: { flex: 1, minWidth: 0 },
    name: { ...u.type.h2, color: color.text, ...SHADOW },
    chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: u.stacked ? 2 : u.px(8) },
    chip: {
      height: u.stacked ? 22 : u.chip, justifyContent: 'center', paddingHorizontal: u.stacked ? 8 : u.px(14), marginRight: u.stacked ? 6 : u.px(8),
      borderRadius: u.radius.chip, borderWidth: Math.max(1, u.px(2)), borderStyle: 'solid', borderColor: 'rgba(242,243,245,.55)',
    },
    chipText: { ...u.type.label, color: color.text },
    clock: { color: color.text, fontSize: u.stacked ? 20 : Math.max(20, u.px(44)), fontVariant: ['tabular-nums'], marginLeft: 16, ...SHADOW },
    middle: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: padX },
    status: { ...u.type.h2, color: color.text, textAlign: 'center', ...SHADOW },
    bottom: { paddingLeft: padX, paddingRight: padX, paddingBottom: u.stacked ? 4 : u.px(30) },
    line: { flexDirection: 'row', alignItems: 'center' },
    ends: { flexDirection: 'row', justifyContent: 'space-between', marginTop: u.stacked ? 4 : u.px(12) },
    state: { ...u.type.meta, color: color.text, marginLeft: u.stacked ? 8 : u.px(14), ...SHADOW },
    stateFirst: { marginLeft: 0 },
    title: { ...(u.stacked ? u.type.h2 : u.type.h1), color: color.text, marginTop: u.stacked ? 4 : u.px(14), ...SHADOW },
    bar: { flex: 1, minWidth: 0, justifyContent: 'center', marginTop: u.stacked ? 6 : u.px(22), marginBottom: u.stacked ? 6 : u.px(22) },
    // The touch area of the seek bar: a finger needs more than the bar's own height.
    seek: { flex: 1, minWidth: 0, justifyContent: 'center', minHeight: u.stacked ? 44 : u.px(48), cursor: 'pointer', userSelect: 'none', touchAction: 'none' },
    time: { ...u.type.meta, color: color.text, fontVariant: ['tabular-nums'] },
    timeLeft: { marginRight: u.stacked ? 10 : u.px(20) },
    timeRight: { marginLeft: u.stacked ? 10 : u.px(20) },
    track: { height: Math.max(4, u.px(8)), borderRadius: 999, overflow: 'hidden', backgroundColor: 'rgba(242,243,245,.22)' },
    fill: { height: '100%', borderRadius: 999, backgroundColor: color.accent },
    knob: { position: 'absolute', width: u.stacked ? 12 : u.px(20), height: u.stacked ? 12 : u.px(20), marginLeft: u.stacked ? -6 : -u.px(10), borderRadius: 999, backgroundColor: color.text },
    dim: { ...u.type.meta, color: color.text2, fontVariant: ['tabular-nums'], flexShrink: 1, ...SHADOW },
    next: { marginLeft: 16, textAlign: 'right' },
    // ── Buttons ──
    row: { flexDirection: 'row', flexWrap: 'wrap', marginTop: u.stacked ? 8 : u.px(28) },
    // The label of the focused button hangs below its own button, so nothing moves.
    cell: { marginRight: !u.stacked ? u.px(22) : narrow ? 3 : 8, marginBottom: u.type.meta.lineHeight + (u.stacked ? 4 : u.px(26)) },
    round: { width: round, height: round, borderRadius: round / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(242,243,245,.16)' },
    hover: { backgroundColor: color.pillHover },
    focused: { backgroundColor: color.focus },
    label: { position: 'absolute', pointerEvents: 'none', left: '50%', top: round + (u.stacked ? 2 : u.px(14)), transform: [{ translateX: '-50%' }], whiteSpace: 'nowrap', ...u.type.meta, color: color.text, ...SHADOW },
    hint: { color: color.text2, fontWeight: '400' },
    pill: {
      minHeight: u.button, justifyContent: 'center', paddingHorizontal: u.stacked ? 18 : u.px(34), paddingVertical: u.stacked ? 8 : u.px(12),
      marginRight: u.stacked ? 10 : u.px(16), marginBottom: u.stacked ? 10 : u.px(16), borderRadius: 999, backgroundColor: color.s3, maxWidth: '100%',
    },
    pillHover: { backgroundColor: '#3A3F49' },
    pillText: { ...u.type.title, color: color.text },
    textFocused: { color: color.onFocus },
    // ── Error ──
    // Nothing plays: the whole screen.
    error: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: color.bg },
    // Below the top bar. From the top, not centred: the warning pushes the buttons down by its own height, so the second
    // click of a double click on Play anyway lands on the text and not on the confirm button.
    errorBody: { position: 'absolute', left: 0, right: 0, bottom: 0, top: narrow ? 100 : u.stacked ? 72 : u.px(170) },
    errorPage: { paddingHorizontal: padX, paddingTop: u.stacked ? 8 : u.px(110), paddingBottom: padY },
    errorTitle: { ...u.type.h1, color: color.text, marginBottom: u.stacked ? 8 : u.px(20) },
    errorText: { ...u.type.bodyLg, color: color.text, maxWidth: u.stacked ? '100%' : u.px(1200) },
    warning: { color: color.warn, marginTop: u.stacked ? 10 : u.px(24), minHeight: u.button },
    code: { ...u.type.meta, color: color.text3, marginTop: u.stacked ? 6 : u.px(12) },
    actions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: u.stacked ? 14 : u.px(40) },
    // ── Side sheets ──
    sheet: {
      position: 'absolute', top: 0, bottom: 0, width: u.stacked ? Math.min(360, Math.round(u.width * 0.86)) : u.px(680), backgroundColor: color.s1,
      paddingTop: padY, paddingHorizontal: u.stacked ? 12 : u.px(32),
    },
    left: { left: 0, ...(u.tv ? { paddingLeft: u.px(64) } : {}) },
    right: { right: 0, ...(u.tv ? { paddingRight: u.px(64) } : {}) },
    sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: round, marginBottom: u.stacked ? 8 : u.px(16) },
    sheetTitle: { ...u.type.h2, color: color.text, flexShrink: 1, paddingLeft: u.stacked ? 12 : u.px(20) },
    empty: { ...u.type.body, color: color.text2, paddingLeft: u.stacked ? 12 : u.px(20) },
    list: { flex: 1, minHeight: 0 },
    option: { height: optionHeight(u), justifyContent: 'center', paddingHorizontal: u.stacked ? 12 : u.px(20), borderRadius: u.stacked ? 8 : u.px(12) },
    optionHover: { backgroundColor: color.s3 },
    optionText: { ...u.type.title, color: color.text },
    current: { color: color.accent },
    currentFocused: { color: color.accentOnWhite },
    guideRow: { paddingVertical: u.stacked ? 10 : u.px(16), paddingHorizontal: u.stacked ? 12 : u.px(20), borderLeftWidth: u.stacked ? 3 : u.px(6), borderStyle: 'solid', borderLeftColor: 'transparent' },
    guideCurrent: { borderLeftColor: color.accent, backgroundColor: color.s2 },
    guideLine: { ...u.type.meta, color: color.text2, marginTop: 2 },
  });
});
export type Styles = ReturnType<typeof styles>;
