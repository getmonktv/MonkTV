// The hero of Home: the focused (or first) title over its backdrop. It only shows; Watch is its own button.
import { memo, type ReactElement } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { FocusContext, useFocusable } from '../../focus';
import { useServices } from '../../services';
import { InfoLine } from '../../ui/art';
import { titleType } from '../../ui/page';
import { PillButton } from '../../ui/press';
import { ART_GRADIENT, color, themed, useUi } from '../../ui/theme';
import { strings } from './strings';
import { textShadow } from '../../ui/css';

export interface HeroInfo {
  title: string;
  info: readonly string[];
  rating?: number;
  overview?: string;
  /** Landscape art; without it the poster stands on the right. */
  backdrop?: string;
  poster?: string;
  /** Only what is surely in the library (or a channel): starts on this button's press. */
  watch?: { label: string; run(): void };
  details?(): void;
}

const styles = themed((u) => StyleSheet.create({
  // Fixed height on a wide viewport: the rows below never move when the title changes.
  box: u.stacked ? { paddingTop: 16, paddingHorizontal: u.gutter }
    : { height: u.px(500), paddingHorizontal: u.gutter, paddingBottom: u.px(20), justifyContent: 'flex-end' },
  overArt: { minHeight: 300, paddingTop: 110, justifyContent: 'flex-end' },
  text: { maxWidth: u.stacked ? '100%' : u.px(1060) },
  title: { color: color.text, marginBottom: u.stacked ? 8 : u.px(16), ...textShadow(2, 8) },
  overview: { ...u.type.bodyLg, color: color.text, maxWidth: u.stacked ? '100%' : u.px(900), marginBottom: u.stacked ? 12 : u.px(20), ...textShadow(2, 8) },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', minHeight: u.button },
  poster: { position: 'absolute', right: u.gutter, bottom: u.px(24), width: u.px(290), height: u.px(435), borderRadius: u.radius.card, backgroundColor: color.s2, backgroundImage: ART_GRADIENT },
}));

export const Hero = memo(function Hero({ info, onHold }: { info: HeroInfo | undefined; /** A button has the focus or the mouse: the title must stay. */ onHold(): void }): ReactElement {
  const { locale, target } = useServices();
  const u = useUi(target.deviceClass);
  const st = styles(u);
  const s = strings[locale];
  const { ref, focusKey } = useFocusable({ focusKey: 'home-hero', focusable: !!(info && (info.watch || info.details)) });
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref as never} style={[st.box, u.stacked && info?.backdrop ? st.overArt : null]} testID="home-hero">
        {info ? <>
          {!u.stacked && !info.backdrop && info.poster ? <Image source={{ uri: info.poster }} style={st.poster} resizeMode="cover" testID="home-hero-poster" /> : null}
          <View style={st.text}>
            <Text style={[titleType(u, info.title), st.title]} numberOfLines={2} accessibilityRole="header" testID="home-hero-title">{info.title}</Text>
            <InfoLine parts={info.info} rating={info.rating} testID="home-hero-info" />
            {info.overview ? <Text style={st.overview} numberOfLines={info.title.length > 18 ? 2 : 3} testID="home-hero-overview">{info.overview}</Text> : null}
            <View style={st.buttons}>
              {info.watch ? <PillButton primary label={info.watch.label} onPress={info.watch.run} onFocus={onHold} onHover={onHold} focusKey="home-watch" testID="home-watch" /> : null}
              {info.details ? <PillButton label={s.details} onPress={info.details} onFocus={onHold} onHover={onHold} focusKey="home-details" testID="home-details" /> : null}
            </View>
          </View>
        </> : null}
      </View>
    </FocusContext.Provider>
  );
});
