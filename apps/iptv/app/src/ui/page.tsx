// The cinematic page of one title (title page and Detail): backdrop, title or logo, info line, overview, then the
// caller's actions. Without landscape art the plain background stays and the poster stands beside the text.
import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { FocusContext, useFocusable } from '../focus';
import { useServices } from '../services';
import { Backdrop, InfoLine } from './art';
import { RevealContext, type Measurable } from './press';
import { ART_GRADIENT, color, themed, useUi, type TypeStyle } from './theme';

export const pageStyles = themed((u) => StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  body: { paddingHorizontal: u.gutter, paddingBottom: u.stacked ? 32 : u.px(54) },
  columns: { flexDirection: u.stacked ? 'column' : 'row' },
  text: u.stacked ? {} : { flex: 1, minWidth: 0 },
  poster: { width: u.stacked ? 112 : u.px(300), height: u.stacked ? 168 : u.px(450), borderRadius: u.radius.card, marginRight: u.stacked ? 0 : u.px(64), marginBottom: u.stacked ? 16 : 0, backgroundColor: color.s2, backgroundImage: ART_GRADIENT },
  title: { color: color.text, maxWidth: u.stacked ? '100%' : u.px(1150), marginBottom: u.stacked ? 10 : u.px(20), textShadow: '0 2px 8px rgba(0,0,0,.9)' },
  logo: { height: u.stacked ? 76 : u.px(150), maxWidth: '100%', marginBottom: u.stacked ? 12 : u.px(24) },
  overview: { ...u.type.bodyLg, color: color.text, maxWidth: u.stacked ? '100%' : u.px(920), marginBottom: u.stacked ? 10 : u.px(16), textShadow: '0 2px 8px rgba(0,0,0,.9)' },
  credits: { ...u.type.meta, color: color.text2, maxWidth: u.stacked ? '100%' : u.px(920), marginBottom: u.stacked ? 14 : u.px(24) },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  h2: { ...u.type.h2, color: color.text, marginTop: u.stacked ? 12 : u.px(24), marginBottom: u.stacked ? 10 : u.px(16) },
  dim: { ...u.type.body, color: color.text2 },
  note: { ...u.type.meta, color: color.text3 },
  message: { ...u.type.h2, color: color.text, marginBottom: u.stacked ? 10 : u.px(16) },
  warn: { ...u.type.meta, color: color.warn },
  warnFocused: { color: '#8A5A00' },
  lineFocused: { color: color.onFocus2 },
  // For screen readers (and the tests): nothing to show.
  hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  attribution: { ...u.type.label, fontWeight: '400', color: color.text3, marginTop: u.stacked ? 20 : u.px(40) },
}));

/** Long titles use the smaller heading, so two lines are enough. */
export const titleType = (u: ReturnType<typeof useUi>, title: string): TypeStyle => (title.length > 26 ? u.type.h1 : u.type.display);

export interface CinemaPageProps {
  testID: string;
  focusKey: string;
  /** testID prefix of the parts: `<id>-title`, `-logo`, `-info`, `-plot`, `-backdrop`. */
  id: string;
  title: string;
  logo?: string | undefined;
  backdrop?: string | undefined;
  poster?: string | undefined;
  info: readonly string[];
  rating?: number | undefined;
  overview?: string | undefined;
  credits?: readonly string[] | undefined;
  children?: ReactNode;
}
export function CinemaPage(p: CinemaPageProps): ReactElement {
  const u = useUi(useServices().target.deviceClass);
  const st = pageStyles(u);
  const [broken, setBroken] = useState<string | undefined>();
  const backdrop = p.backdrop === broken ? undefined : p.backdrop;
  // A logo that cannot be loaded leaves the title as text.
  const [brokenLogo, setBrokenLogo] = useState<string | undefined>();
  const logo = p.logo === brokenLogo ? undefined : p.logo;
  // The box takes the logo's own shape, so it lines up with the text on the left ('contain' centres it in a wider box).
  const [logoSize, setLogoSize] = useState<{ uri: string; ratio: number } | undefined>();
  useEffect(() => {
    if (!logo) return;
    let live = true;
    Image.getSize(logo, (w, h) => { if (live && h > 0) setLogoSize({ uri: logo, ratio: w / h }); }, () => undefined);
    return () => { live = false; };
  }, [logo]);
  const logoFit = u.stacked ? { w: 220, h: 76 } : { w: u.px(640), h: u.px(150) };
  const logoWidth = logoSize && logoSize.uri === logo ? Math.min(logoFit.w, logoFit.h * logoSize.ratio) : logoFit.w;
  const scroll = useRef<ScrollView>(null);
  const { ref, focusKey } = useFocusable({ focusKey: p.focusKey, saveLastFocusedChild: true });
  // A position that depends only on the node's place in the page (not on the scroll offset, which is reported late): the
  // top of the page for the first actions, then the focused one a little below the middle.
  const reveal = useCallback((node: Measurable) => {
    if (!ref.current) return;
    node.measureLayout(ref.current, (_x, top, _w, height) => {
      scroll.current?.scrollTo({ y: Math.max(0, top + height / 2 - (u.height - u.bar) * 0.6), animated: false });
    }, () => undefined);
  }, [u, ref]);
  return (
    <View testID={p.testID} style={st.root}>
      <Backdrop uri={backdrop} onBroken={setBroken} testID={`${p.id}-backdrop`} />
      <ScrollView ref={scroll} style={{ flex: 1 }}>
        <RevealContext.Provider value={reveal}>
          <FocusContext.Provider value={focusKey}>
            <View ref={ref as never} style={[st.body, st.columns, { paddingTop: u.stacked ? (backdrop ? 120 : 16) : u.px(40) }]}>
              {!backdrop && p.poster ? <Image source={{ uri: p.poster }} style={st.poster} resizeMode="cover" testID={`${p.id}-poster`} /> : null}
              <View style={st.text}>
                {logo
                  ? <Image source={{ uri: logo }} onError={() => setBrokenLogo(logo)} style={[st.logo, { width: logoWidth }]} resizeMode="contain" accessibilityLabel={p.title} testID={`${p.id}-logo`} />
                  : <Text style={[titleType(u, p.title), st.title]} accessibilityRole="header" numberOfLines={3} testID={`${p.id}-title`}>{p.title}</Text>}
                <InfoLine parts={p.info} rating={p.rating} testID={`${p.id}-info`} />
                {p.overview ? <Text style={st.overview} testID={`${p.id}-plot`} {...(u.stacked ? {} : { numberOfLines: 5 })}>{p.overview}</Text> : null}
                {p.credits?.length ? <Text style={st.credits} testID={`${p.id}-credits`}>{p.credits.join(' · ')}</Text> : null}
                {p.children}
              </View>
            </View>
          </FocusContext.Provider>
        </RevealContext.Provider>
      </ScrollView>
    </View>
  );
}
