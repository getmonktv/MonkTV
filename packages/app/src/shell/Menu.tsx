// The section menu the app draws (an iPhone's is the system's: platform `Tabs`). Wide screens: a slim rail of icons on
// the left that opens with labels while it has the focus, in one group at its middle: Search (everything), the main
// sections, Settings; the section shown keeps a pill. Phones: a bar of five tabs and, apart from it, the round button
// that searches everything (Material 3 on Android, the dock elsewhere); an iPhone's dock has four, Settings being
// Home's gear.
import { memo, useCallback, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { nav } from '../nav';
import { Gradient } from '../platform';
import { useStrings } from '../i18n';
import { Icon } from '../ui/Icon';
import { MotionView, useFrom } from '../ui/motion';
import { Pressable, Ring, usePress } from '../ui/press';
import {
  DOCK_EDGE,
  color,
  dim,
  fade,
  motion,
  panelLight,
  tint,
  useChrome,
  useUi,
  veil,
  type Chrome,
  type Ui,
} from '../ui/theme';
import { Text } from '../ui/Text';
import { SEARCH, SECTIONS, menuKey, phoneTabs, sectionOf, tabOf, type Section, type SectionId } from './sections';
import { shellStrings } from './strings';

/** react-native-web applies pointerEvents from created styles. */
const pe = StyleSheet.create({ none: { pointerEvents: 'none' } });

/** A menu item opens its section at its root, as a TV's rail does (the system's tab bar keeps each tab's pages: App). */
const openSection = (s: Section): void => nav.reset(s.screen, s.params);

export function Menu({ active }: { active: SectionId | undefined }): ReactElement {
  const u = useUi();
  return u.stacked ? <Tabs active={active} /> : <Rail active={active} />;
}

function Rail({ active }: { active: SectionId | undefined }): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings);
  const {
    ref,
    focusKey,
    hasFocusedChild: open,
  } = useFocusable({
    focusKey: 'menu',
    trackChildren: true,
    saveLastFocusedChild: false,
    ...(active ? { preferredChildFocusKey: menuKey(active) } : {}),
  });
  const itemH = u.px(76);
  const fadeW = u.px(240);
  const item = (sec: Section): ReactElement => (
    <RailItem
      key={sec.id}
      section={sec}
      label={sec.place === 'search' ? t.searchEverything : t.sections[sec.id]}
      active={sec.id === active}
      open={open}
      height={itemH}
    />
  );
  return (
    <FocusContext.Provider value={focusKey}>
      {/* Open: the screen steps back, and the labels sit on the page colour, never on the screen's text. */}
      {open ? <RailCover u={u} fade={fadeW} /> : null}
      <View
        style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: open ? u.railOpen : u.rail, zIndex: 10 }}
        testID="menu"
      >
        {open ? null : (
          <Gradient
            colors={[fade(0.9), fade(0.5), fade(0)]}
            direction="right"
            style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: u.rail * 1.5 }}
          />
        )}
        {/* The focus box keeps the collapsed width while the labels open past it: norigin compares boxes, and an open
            rail over the screen would never let the remote go back right. */}
        <View
          ref={ref}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: u.rail,
            paddingLeft: u.px(18),
            justifyContent: 'center',
          }}
        >
          {/* Three groups together in one focus box: Up and Down walk them in SECTIONS order. */}
          {SECTIONS.filter((x) => x.place === 'search').map(item)}
          <View style={{ marginVertical: u.px(24) }}>{SECTIONS.filter((x) => !x.place).map(item)}</View>
          {SECTIONS.filter((x) => x.place === 'end').map(item)}
        </View>
      </View>
    </FocusContext.Provider>
  );
}

const RailItem = memo(function RailItem({
  section,
  label,
  active,
  open,
  height,
}: {
  section: Section;
  label: string;
  active: boolean;
  open: boolean;
  height: number;
}): ReactElement {
  const u = useUi();
  const onPress = useCallback(() => openSection(section), [section]);
  const { ref, focused, press } = usePress({ focusKey: menuKey(section.id), onPress });
  // The section shown: an accent pill with an accent bar at the rail's edge; the focus: a lighter pill and the ring.
  const ink = active ? color.accent : focused ? color.bone : color.ash;
  const icon = u.px(34);
  return (
    <Pressable
      ref={ref}
      onPress={press}
      accessibilityRole="tab"
      accessibilityLabel={label}
      aria-selected={active}
      testID={menuKey(section.id)}
      style={{
        height,
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: u.px(8),
        borderRadius: u.radius.pill,
        paddingLeft: (u.rail - u.px(36) - icon) / 2,
        // The section shown: an accent pill (as Settings' tabs); the focus adds a lighter pill and the ring.
        backgroundColor: active ? tint(0.14) : focused ? veil(0.1) : 'transparent',
        width: open ? u.railOpen - u.px(36) : u.rail - u.px(36),
      }}
    >
      <Icon name={section.icon} size={icon} color={ink} />
      {open ? <RailLabel u={u} label={label} tint={ink} active={active} /> : null}
      {active ? (
        <View
          style={{
            position: 'absolute',
            left: -u.px(18),
            top: height * 0.28,
            bottom: height * 0.28,
            width: u.px(4),
            borderTopRightRadius: 999,
            borderBottomRightRadius: 999,
            backgroundColor: color.accent,
          }}
        />
      ) : null}
      <Ring u={u} radius={u.radius.pill} on={focused} />
    </Pressable>
  );
});

/** The open rail: the screen dims and the labels' column fills with the page colour, fading in. */
function RailCover({ u, fade: w }: { u: Ui; fade: number }): ReactElement {
  const enter = useFrom({ opacity: 0 }, motion.fastMs);
  return (
    <MotionView
      style={[pe.none, { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 9 }, enter as object]}
    >
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: dim(0.7) }} />
      <View
        style={[
          { position: 'absolute', left: 0, top: 0, bottom: 0, width: u.railOpen, backgroundColor: fade(0.97) },
          panelLight(),
          { borderRightWidth: 1 },
        ]}
      />
      <Gradient
        colors={[fade(0.96), fade(0)]}
        direction="right"
        style={{ position: 'absolute', left: u.railOpen, top: 0, bottom: 0, width: w }}
      />
    </MotionView>
  );
}

function RailLabel({ u, label, tint, active }: { u: Ui; label: string; tint: string; active: boolean }): ReactElement {
  const enter = useFrom({ opacity: 0 }, motion.fastMs);
  return (
    <MotionView style={enter as object}>
      <Text
        variant="heading"
        numberOfLines={1}
        style={{ color: tint, marginLeft: u.px(24), fontWeight: active ? '700' : '500' }}
      >
        {label}
      </Text>
    </MotionView>
  );
}

/** The phone bar, drawn the device's way (`useChrome().tabs`) with the same tabs (five; four on an iPhone) and the
 *  round button that searches everything:
 *  - 'm3' (Android): a Material 3 navigation bar across the bottom, with a pill behind the chosen icon and a tonal
 *    search circle at its end;
 *  - 'dock' (the web, iPhones before iOS 26.1): a pill and a circle 12 pt apart above the home indicator, on the
 *    page colour. */
function Tabs({ active }: { active: SectionId | undefined }): ReactElement {
  const c = useChrome();
  const insets = useSafeAreaInsets();
  const tab = active ? tabOf(sectionOf(active)) : undefined;
  if (c.tabs === 'm3') return <M3Tabs c={c} tab={tab} inset={insets.bottom} />;
  return <DockTabs c={c} tab={tab} inset={insets.bottom} />;
}

/** One tab: its icon and its short name. The bars give it its size and what marks the chosen one. */
function TabButton({
  s,
  on,
  style,
  children,
}: {
  s: Section;
  on: boolean;
  style: object;
  children: ReactNode;
}): ReactElement {
  const t = useStrings(shellStrings);
  return (
    <Pressable
      onPress={() => openSection(s)}
      accessibilityRole="tab"
      accessibilityLabel={t.sections[s.id]}
      aria-selected={on}
      testID={menuKey(s.id)}
      ripple="borderless"
      style={style}
    >
      {children}
    </Pressable>
  );
}

function TabLabel({ s, on, size }: { s: Section; on: boolean; size: number }): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings);
  return (
    <Text
      numberOfLines={1}
      style={{
        fontSize: size,
        lineHeight: Math.round(size * 1.3),
        color: on ? color.accent : color.ash,
        fontFamily: u.type.caption.fontFamily,
        fontWeight: on ? '700' : '500',
      }}
    >
      {t.tabs[s.id]}
    </Text>
  );
}

/** The button that searches everything: a circle of `size`, ringed while Search is the section shown. */
function SearchButton({ on, size, style }: { on: boolean; size: number; style?: object }): ReactElement {
  const t = useStrings(shellStrings);
  return (
    <Pressable
      onPress={() => openSection(SEARCH)}
      accessibilityRole="tab"
      accessibilityLabel={t.searchEverything}
      aria-selected={on}
      testID={menuKey(SEARCH.id)}
      ripple="borderless"
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 2,
          borderColor: on ? color.accent : 'transparent',
        },
        style,
      ]}
    >
      <Icon name={SEARCH.icon} size={24} color={color.bone} />
    </Pressable>
  );
}

/** Android: the Material 3 navigation bar, 64 dp over the gesture area, in the chrome colour. */
function M3Tabs({ c, tab, inset }: { c: Chrome; tab: SectionId | undefined; inset: number }): ReactElement {
  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: c.tabHeight + inset,
        paddingBottom: inset,
        paddingHorizontal: 8,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: c.colors.chrome,
        zIndex: 10,
      }}
      testID="tabs"
    >
      {phoneTabs(c.gear).map((s) => {
        const on = s.id === tab;
        return (
          <TabButton
            key={s.id}
            s={s}
            on={on}
            style={{ flex: 1, height: c.tabHeight, alignItems: 'center', justifyContent: 'center' }}
          >
            <View
              style={{
                width: 56,
                height: 32,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? c.colors.indicator : 'transparent',
              }}
              {...(on ? { testID: 'tabs-indicator' } : {})}
            >
              <Icon name={s.icon} size={24} color={on ? color.accent : color.ash} />
            </View>
            <View style={{ marginTop: 4 }}>
              <TabLabel s={s} on={on} size={12} />
            </View>
          </TabButton>
        );
      })}
      <SearchButton on={tab === SEARCH.id} size={48} style={{ marginLeft: 4, backgroundColor: c.colors.indicator }} />
    </View>
  );
}

/** The web and iPhones before iOS 26.1: a pill of the tabs and the search circle, on the page colour above the home
 *  indicator. */
function DockTabs({ c, tab, inset }: { c: Chrome; tab: SectionId | undefined; inset: number }): ReactElement {
  const h = c.tabHeight;
  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        flexDirection: 'row',
        paddingHorizontal: 16,
        paddingBottom: inset || DOCK_EDGE,
        backgroundColor: fade(0.97),
        zIndex: 10,
      }}
      testID="tabs"
    >
      <View
        style={{
          flex: 1,
          height: h,
          flexDirection: 'row',
          borderRadius: h / 2,
          backgroundColor: c.colors.chrome,
          borderWidth: 1,
          borderColor: color.hairline,
          marginRight: 12,
        }}
      >
        {phoneTabs(c.gear).map((s) => {
          const on = s.id === tab;
          return (
            <TabButton key={s.id} s={s} on={on} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={s.icon} size={22} color={on ? color.accent : color.ash} />
              <View style={{ marginTop: 3 }}>
                <TabLabel s={s} on={on} size={11} />
              </View>
            </TabButton>
          );
        })}
      </View>
      <SearchButton on={tab === SEARCH.id} size={h} style={{ backgroundColor: c.colors.chrome }} />
    </View>
  );
}
