// Artwork of design A: the full-bleed backdrop with its one scrim, the rating and text chips, and the info line.
import { memo, useCallback, useEffect, useState, type ReactElement } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useServices } from '../services';
import { SCRIM, SCRIM_STACKED, color, motion, ratingText, themed, useUi } from './theme';
import { textShadow } from './css';

const styles = themed((u) => StyleSheet.create({
  // Under the section menu too: the menu is a transparent bar over the artwork.
  box: { position: 'absolute', left: 0, right: 0, top: -u.bar, backgroundColor: color.bg, overflow: 'hidden', ...(u.stacked ? { height: Math.min(u.height * 0.62, 460) } : { bottom: 0 }) },
  layer: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  scrim: { backgroundImage: u.stacked ? SCRIM_STACKED : SCRIM },
  infoRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: u.stacked ? 10 : u.px(16) },
  info: { ...u.type.meta, color: color.text, marginRight: u.px(16), ...textShadow(2, 8) },
  chip: { height: u.chip, justifyContent: 'center', paddingHorizontal: u.stacked ? 8 : u.px(14), borderRadius: u.radius.chip, marginRight: u.stacked ? 6 : u.px(10) },
  gold: { backgroundColor: color.gold },
  goldText: { ...u.type.label, color: '#000' },
}));

/** The image behind Home, a title page or Detail (landscape art only). The new one shows once it has loaded: a 300 ms
 *  fade, a hard cut on tv-low. */
export const Backdrop = memo(function Backdrop({ uri, testID, onBroken }: {
  uri?: string | undefined; testID?: string; /** The image cannot be loaded (stable function). */ onBroken?(uri: string): void;
}): ReactElement {
  const u = useUi(useServices().target.deviceClass);
  const st = styles(u);
  const [shown, setShown] = useState<{ front?: string; back?: string }>({});
  const loaded = useCallback((x: string) => setShown((s) => (s.front === x ? s : { front: x, ...(s.front ? { back: s.front } : {}) })), []);
  const { back } = shown;
  useEffect(() => {
    if (!back) return;
    const t = setTimeout(() => setShown((s) => (s.front ? { front: s.front } : {})), u.low ? 0 : motion.backdropFadeMs + 50);
    return () => clearTimeout(t);
  }, [back, u.low]);
  const layers = uri ? [back, shown.front, uri].filter((x, i, all): x is string => !!x && all.indexOf(x) === i) : [];
  return (
    <View style={[st.box, { pointerEvents: 'none' }]}>
      {layers.map((x) => (
        <View key={x} style={[st.layer, { opacity: x === uri && x !== shown.front ? 0 : 1 }, u.low ? null : { transitionProperty: 'opacity', transitionDuration: `${motion.backdropFadeMs}ms` }]}>
          <Image source={{ uri: x }} style={st.layer} resizeMode="cover" onLoad={() => { if (x === uri) loaded(x); }} onError={() => onBroken?.(x)}
            dataSet={{ uri: x }} {...(testID && x === uri ? { testID } : {})} />
        </View>
      ))}
      <View style={[st.layer, st.scrim]} />
    </View>
  );
});

export function RatingChip({ value, testID }: { value: number; testID?: string }): ReactElement {
  const { locale, target } = useServices();
  const st = styles(useUi(target.deviceClass));
  return <View style={[st.chip, st.gold]} testID={testID}><Text style={st.goldText}>{`★ ${ratingText(value, locale)}`}</Text></View>;
}

/** "2025 · Thriller · 1 h 58 min" and the rating chip. */
export function InfoLine({ parts, rating, testID }: { parts: readonly string[]; rating?: number | undefined; testID?: string }): ReactElement | null {
  const st = styles(useUi(useServices().target.deviceClass));
  if (!parts.length && !rating) return null;
  return (
    <View style={st.infoRow}>
      {parts.length ? <Text style={st.info} testID={testID}>{parts.join(' · ')}</Text> : null}
      {rating ? <RatingChip value={rating} {...(testID ? { testID: `${testID}-rating` } : {})} /> : null}
    </View>
  );
}
