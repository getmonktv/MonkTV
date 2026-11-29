// Live TV pieces shared by Live, Guide and Player (design A colours, design B layout): the logo plate, the progress bar of
// a programme and the LIVE chip. Plain views, no animation: they are mounted in long lists.
import { memo, useState, type ReactElement } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { color, themed, type Ui } from './theme';

/** White text on it: 4.8 (TOKENS §2). */
export const LIVE_RED = '#D92D20';

const styles = themed((u) => StyleSheet.create({
  plate: { alignItems: 'center', justifyContent: 'center', backgroundColor: color.s2, borderRadius: u.radius.chip, overflow: 'hidden' },
  plateText: { ...u.type.label, fontSize: Math.max(10, u.px(16)), lineHeight: Math.max(12, u.px(19)), color: color.text2, textAlign: 'center', paddingHorizontal: 4 },
  track: { backgroundColor: color.s3, overflow: 'hidden' },
  chip: { alignSelf: 'flex-start', paddingHorizontal: u.px(12), paddingVertical: u.px(4), borderRadius: u.radius.chip, backgroundColor: LIVE_RED },
  chipText: { ...u.type.label, color: '#fff' },
}));

/** A channel logo in a fixed plate; the channel name when there is no logo or it cannot be loaded. `wait` shows the name
 *  without asking for the image (a held key). */
export const LogoPlate = memo(function LogoPlate(p: { u: Ui; src: string | undefined; name: string; width: number; height: number; wait?: boolean; testID?: string }): ReactElement {
  const st = styles(p.u);
  const [broken, setBroken] = useState<string | undefined>();
  const box = { width: p.width, height: p.height };
  const src = p.src && !p.wait && p.src !== broken ? p.src : undefined;
  const pad = Math.round(p.height * 0.1);
  return (
    <View style={[st.plate, box]}>
      {src
        ? <Image source={{ uri: src }} style={{ width: p.width - pad * 2, height: p.height - pad * 2 }} resizeMode="contain" onError={() => setBroken(src)} testID={p.testID} />
        : <Text style={st.plateText} numberOfLines={2} testID={p.testID ? `${p.testID}-placeholder` : undefined}>{p.name}</Text>}
    </View>
  );
});

/** 0..1. `onFocus`: it stands on a focused (white) row. */
export function Progress(p: { u: Ui; value: number; height?: number; onFocus?: boolean; testID?: string }): ReactElement {
  const height = p.height ?? Math.max(2, p.u.px(4));
  const pct = Math.round(Math.min(1, Math.max(0, p.value)) * 100);
  return (
    <View style={[styles(p.u).track, { height, borderRadius: height / 2 }, p.onFocus ? { backgroundColor: '#C9CDD4' } : null]} testID={p.testID}>
      <View style={{ width: `${pct}%`, height, borderRadius: height / 2, backgroundColor: p.onFocus ? color.accentOnWhite : color.accent }} />
    </View>
  );
}

export function LiveChip(p: { u: Ui; label?: string }): ReactElement {
  const st = styles(p.u);
  return <View style={st.chip}><Text style={st.chipText}>{p.label ?? 'LIVE'}</Text></View>;
}
