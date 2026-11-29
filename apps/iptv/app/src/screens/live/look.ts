// Sizes and styles of the Live screen (design B layout, design A colours; px on a 1920x1080 TV, see ui/theme.ts). The list
// sizes are fixed: getFixedItemSize returns them, so a row never has another height. Focus is a white fill with the same
// geometry and no transition. (styles.ts keeps the older look that Guide and Player still use.)
import { StyleSheet } from 'react-native';
import type { Rect } from '../../contracts';
import { color, themed, type Ui } from '../../ui/theme';

export interface LiveSizes {
  row: number; header: number;
  /** Rail item: its height, or its width in the row of chips of a small screen. */
  rail: number;
  logo: { width: number; height: number };
  bigLogo: { width: number; height: number };
  /** The preview box, 16:9 (explicit: no aspect-ratio on the old TVs). */
  video: Pick<Rect, 'width' | 'height'>;
}

// Weights of the list and the info pane in what the categories leave.
const RAIL = 320, RAIL_GAP = 24, LIST = 712, INFO_GAP = 40, INFO = 632;

export const sizes = themed((u: Ui): LiveSizes => {
  if (u.stacked) {
    const width = Math.floor(Math.min(u.width - u.gutter * 2, u.height * 0.32 * 16 / 9));
    return { row: 68, header: 40, rail: 148, logo: { width: 64, height: 40 }, bigLogo: { width: 96, height: 60 }, video: { width, height: Math.round(width * 9 / 16) } };
  }
  const free = u.width - u.gutter * 2 - u.px(RAIL) - u.px(RAIL_GAP) - u.px(INFO_GAP);
  const width = Math.floor(Math.min(free * INFO / (LIST + INFO), u.px(INFO)));
  return {
    row: u.px(88), header: u.px(56), rail: u.px(64),
    logo: { width: u.px(96), height: u.px(54) }, bigLogo: { width: u.px(128), height: u.px(80) },
    video: { width, height: Math.round(width * 9 / 16) },
  };
});

export const look = themed((u) => {
  const z = sizes(u);
  const side = u.stacked ? 8 : u.px(16);
  const radius = u.stacked ? 10 : u.px(12);
  const markSize = u.stacked ? 16 : u.px(26), stroke = Math.max(1, Math.round(markSize / 11));
  const handAt = Math.round((markSize - stroke * 3) / 2), handLong = Math.round(markSize * 0.24);
  const oneLine = (t: Ui['type']['meta']) => ({ ...t, lineHeight: Math.round(t.fontSize * 1.25) });
  return StyleSheet.create({
    // Transparent: the persistent player layer is below the screens and shows through the preview box (App.tsx; the app
    // root has the page colour). The columns beside the box are opaque, so nothing else of the layer can show.
    root: { flex: 1, flexDirection: u.stacked ? 'column' : 'row', backgroundColor: 'transparent' },
    empty: { ...u.type.body, color: color.text2, padding: u.stacked ? 16 : u.px(24) },
    emptyScreen: { paddingHorizontal: u.gutter, paddingVertical: u.stacked ? 16 : u.px(24) },

    rail: u.stacked
      ? { height: 56, paddingHorizontal: 12, backgroundColor: color.bg }
      : { width: u.gutter + u.px(RAIL), paddingLeft: u.gutter, paddingTop: u.px(8), backgroundColor: color.bg },
    // Its items are positioned absolutely: without a height the row of chips has none.
    chipRow: { height: 48, flexGrow: 0, flexShrink: 0 },
    railGap: { width: u.px(RAIL_GAP), backgroundColor: color.bg },
    railItem: u.stacked
      ? { height: 48, width: z.rail - 8, marginRight: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', borderRadius: 999, backgroundColor: color.s2 }
      : { height: z.rail, paddingLeft: u.px(20), paddingRight: u.px(16), flexDirection: 'row', alignItems: 'center', borderRadius: radius },
    railSelected: u.stacked ? { backgroundColor: color.s3 } : {},
    railBar: u.stacked
      ? { position: 'absolute', left: 16, right: 16, bottom: 4, height: 3, borderRadius: 2, backgroundColor: color.accent }
      : { position: 'absolute', left: 0, top: Math.round(z.rail / 4), height: Math.round(z.rail / 2), width: Math.max(3, u.px(6)), borderRadius: u.px(3), backgroundColor: color.accent },
    railText: { ...oneLine(u.type.body), fontWeight: '600', color: color.text2, flex: 1 },
    railIndent: { paddingLeft: u.stacked ? 0 : u.px(20) },
    railTextSelected: { color: color.text, fontWeight: '800' },
    count: { ...oneLine(u.type.meta), color: color.text3, marginLeft: side, fontVariant: ['tabular-nums'] },

    list: u.stacked
      ? { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 0, paddingHorizontal: 8, backgroundColor: color.bg }
      : { flexGrow: LIST, flexShrink: 1, flexBasis: 0, minWidth: 0, paddingTop: u.px(8), backgroundColor: color.bg },
    fill: { flex: 1 },
    header: { height: z.header, justifyContent: 'flex-end', paddingHorizontal: side, paddingBottom: u.stacked ? 6 : u.px(10) },
    headerText: { ...u.type.label, color: color.text2, letterSpacing: 0.5 },
    row: { height: z.row, flexDirection: 'row', alignItems: 'center', paddingLeft: u.stacked ? 4 : u.px(8), paddingRight: side, borderRadius: radius, overflow: 'hidden' },
    hover: { backgroundColor: color.s3 },
    focused: { backgroundColor: color.focus },
    number: { ...oneLine(u.type.meta), width: u.stacked ? 44 : u.px(80), marginRight: side, color: color.text3, textAlign: 'right', fontVariant: ['tabular-nums'] },
    body: { flex: 1, minWidth: 0, marginLeft: u.stacked ? 10 : u.px(18) },
    line: { flexDirection: 'row', alignItems: 'center' },
    name: { ...u.type.title, color: color.text, flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
    mark: { ...oneLine(u.type.meta), color: color.text2, marginLeft: u.stacked ? 8 : u.px(14) },
    // Catch-up: a clock made of views (the TVs' fonts draw the glyph very small, or not at all).
    clock: { width: markSize, height: markSize, marginLeft: u.stacked ? 8 : u.px(14), borderWidth: stroke, borderStyle: 'solid', borderColor: color.text2, borderRadius: markSize / 2 },
    clockOn: { borderColor: color.onFocus2 },
    hand: { position: 'absolute', left: handAt, top: handAt - handLong, width: stroke, height: handLong + stroke, backgroundColor: color.text2 },
    handShort: { position: 'absolute', left: handAt, top: handAt, width: handLong, height: stroke, backgroundColor: color.text2 },
    handOn: { backgroundColor: color.onFocus2 },
    now: { ...u.type.meta, fontWeight: '400', color: color.text2, flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
    noGuide: { color: color.text3 },
    left: { ...u.type.meta, fontWeight: '500', color: color.text2, marginLeft: side, fontVariant: ['tabular-nums'] },
    rowBar: { width: u.stacked ? 44 : u.px(112), marginLeft: side },
    on: { color: color.onFocus },
    on2: { color: color.onFocus2 },
    playing: { color: color.accent },
    playingOn: { color: color.accentOnWhite },

    // Always transparent: the video is under it.
    info: u.stacked
      ? { alignItems: 'center', paddingBottom: 8, backgroundColor: 'transparent' }
      : { flexGrow: INFO, flexShrink: 1, flexBasis: 0, minWidth: 0, marginLeft: u.px(INFO_GAP), marginRight: u.gutter, paddingTop: u.px(8), paddingBottom: u.px(40), overflow: 'hidden', backgroundColor: 'transparent' },
    infoFill: { flex: 1, minHeight: 0 },
    // Square corners: rounded ones can take the video off its hardware plane (TOKENS-B §7).
    video: { width: z.video.width, height: z.video.height, marginBottom: u.stacked ? 0 : u.px(20), backgroundColor: 'transparent' },
    videoNote: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: side },
    videoIdle: { backgroundColor: color.s1 },
    videoText: { ...u.type.meta, color: color.text2, marginTop: u.stacked ? 8 : u.px(14), textAlign: 'center' },
    videoTop: { position: 'absolute', left: side, top: side, right: side, flexDirection: 'row', alignItems: 'center' },
    videoName: { flexShrink: 1, marginLeft: side, paddingHorizontal: u.stacked ? 8 : u.px(12), paddingVertical: u.px(4), borderRadius: u.radius.chip, backgroundColor: color.chipOnArt },
    videoNameText: { ...u.type.label, color: color.text },
    identity: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
    identityText: { flex: 1, minWidth: 0, marginLeft: u.px(20) },
    identityName: { ...u.type.title, color: color.text },
    chips: { flexDirection: 'row', marginTop: u.px(8), overflow: 'hidden' },
    chip: { marginRight: u.px(10), paddingHorizontal: u.px(12), paddingVertical: u.px(4), borderRadius: u.radius.chip, backgroundColor: color.s3 },
    chipText: { ...u.type.label, color: color.text },
    title: { ...u.type.h2, color: color.text, marginTop: u.px(20), flexShrink: 0 },
    times: { flexDirection: 'row', alignItems: 'center', marginTop: u.px(10), flexShrink: 0 },
    timesText: { ...u.type.meta, color: color.text2, fontVariant: ['tabular-nums'] },
    infoBar: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, maxWidth: u.px(240), marginHorizontal: u.px(16) },
    none: { ...u.type.body, color: color.text2, marginTop: u.px(20) },
    divider: { height: Math.max(1, u.px(2)), marginTop: u.px(18), marginBottom: u.px(10), backgroundColor: color.line, flexShrink: 0 },
    // What does not fit is cut, between rows or not: the hints below always show.
    coming: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 0, overflow: 'hidden' },
    comingRow: { flexDirection: 'row', alignItems: 'center', height: u.px(44) },
    comingTime: { ...oneLine(u.type.meta), width: u.px(120), color: color.text3, fontVariant: ['tabular-nums'] },
    comingTitle: { ...oneLine(u.type.meta), fontWeight: '400', color: color.text2, flex: 1 },
    hints: { flexDirection: 'row', flexWrap: 'wrap', height: u.px(48), marginTop: u.px(8), overflow: 'hidden', flexShrink: 0 },
    hint: { flexDirection: 'row', alignItems: 'center', height: u.px(48), marginRight: u.px(18) },
    key: { minWidth: u.px(44), alignItems: 'center', paddingHorizontal: u.px(10), paddingVertical: u.px(4), marginRight: u.px(10), borderRadius: u.radius.chip, backgroundColor: color.s3 },
    keyText: { ...u.type.label, color: color.text },
    hintText: { ...oneLine(u.type.meta), color: color.text3 },

    entry: {
      position: 'absolute', right: u.gutter, top: u.stacked ? 8 : u.px(16), minWidth: u.stacked ? 180 : u.px(360), maxWidth: u.stacked ? u.width - u.gutter * 2 : u.px(720),
      paddingHorizontal: u.stacked ? 16 : u.px(32), paddingVertical: u.stacked ? 12 : u.px(20), borderRadius: radius, backgroundColor: color.glass,
    },
    digits: { ...u.type.h1, color: color.text, fontVariant: ['tabular-nums'] },
    digitsName: { ...u.type.body, color: color.text2 },
    overlay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(8,9,10,.72)' },
    dialog: { width: u.stacked ? u.width - u.gutter * 2 : u.px(760), maxHeight: '90%', padding: u.stacked ? 16 : u.px(32), borderRadius: u.px(20), backgroundColor: color.s1 },
    dialogTitle: { ...u.type.h2, color: color.text, marginBottom: u.stacked ? 12 : u.px(16) },
    option: { minHeight: u.stacked ? 48 : u.px(72), paddingHorizontal: u.stacked ? 12 : u.px(24), justifyContent: 'center', borderRadius: radius },
    optionText: { ...u.type.title, color: color.text },
  });
});
export type Look = ReturnType<typeof look>;

/** The quality a channel name ends or is marked with ("Uno FHD", "Uno ᵁᴴᴰ"), undefined when it says none. */
export function qualityOf(name: string): string | undefined {
  const m = /(?:^|[^\p{L}\p{N}])(8K|4K|UHD|FHD|QHD|HD|SD)(?![\p{L}\p{N}])/iu.exec(name.normalize('NFKC'));
  return m ? m[1]!.toUpperCase() : undefined;
}

/** Whole minutes to go, at least one. */
export const minutesLeft = (stop: number, nowSec: number): number => Math.max(1, Math.ceil((stop - nowSec) / 60));
export const progressOf = (p: { start: number; stop: number }, nowSec: number): number => (nowSec - p.start) / Math.max(1, p.stop - p.start);

const counts = new Map<string, Intl.NumberFormat>();
/** 8.921 / 8,921. */
export function countText(n: number, locale: 'it' | 'en'): string {
  let f = counts.get(locale);
  if (!f) counts.set(locale, f = new Intl.NumberFormat(locale));
  return f.format(n);
}
