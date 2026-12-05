// The section menu the app draws (an iPhone's is the system's: platform `Tabs`). Wide screens: a slim rail of icons on
// the left that opens with labels while it has the focus, in one group at its middle: Search (everything), the main
// sections, Settings; the section shown keeps a pill. In the Cards layout a bar along the top instead: the profile's
// avatar on its left (it opens "Who's watching?"), the same items as pills of an icon and a label in its middle,
// Settings an icon on its right beside the clock. Phones: a bar of five tabs and, apart from it, the round button
// that searches everything (Material 3 on Android, the dock elsewhere); an iPhone's dock has four, Settings being
// Home's gear.
import { memo, useCallback, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { nav, useNav } from '../nav';
import { Gradient } from '../platform';
import { formatTime, useLang, useStrings } from '../i18n';
import { Icon } from '../ui/Icon';
import { MotionView, useFrom, useLift } from '../ui/motion';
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
import {
  SEARCH,
  SECTIONS,
  menuKey,
  phoneTabs,
  sectionOf,
  shownIn,
  tabOf,
  type Section,
  type SectionId,
} from './sections';
import { profiles, useProfiles } from '../state';
import { Avatar } from './Profiles';
import { topBarHeight, useCards } from './screen';
import { shellStrings } from './strings';

/** react-native-web applies pointerEvents from created styles. */
const pe = StyleSheet.create({ none: { pointerEvents: 'none' }, boxNone: { pointerEvents: 'box-none' } });

/** A menu item opens its section at its root, as a TV's rail does (the system's tab bar keeps each tab's pages: App). */
const openSection = (s: Section): void => nav.reset(s.screen, s.params);

export function Menu({ active }: { active: SectionId | undefined }): ReactElement {
  const u = useUi();
  const cards = useCards();
  return u.stacked ? <Tabs active={active} /> : cards ? <TopBar active={active} /> : <Rail active={active} />;
}

/** The Cards layout's menu: one row along the top over a fade of the page colour; the remote reaches it by Up from the
 *  top of a screen (or Back at a section's root) and leaves it by Down. */
function TopBar({ active }: { active: SectionId | undefined }): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings);
  const { ref, focusKey } = useFocusable({
    focusKey: 'menu',
    trackChildren: false,
    saveLastFocusedChild: false,
    ...(active ? { preferredChildFocusKey: menuKey(active) } : {}),
  });
  const h = topBarHeight(u);
  const item = (sec: Section): ReactElement => (
    <BarItem
      key={sec.id}
      section={sec}
      label={sec.place === 'search' ? t.barSearch : t.tabs[sec.id]}
      active={sec.id === active}
      iconOnly={sec.place === 'end'}
    />
  );
  return (
    <FocusContext.Provider value={focusKey}>
      <View
        style={[pe.boxNone, { position: 'absolute', left: 0, top: 0, right: 0, height: h, zIndex: 10 }]}
        testID="menu"
      >
        <Gradient
          colors={[fade(0.92), fade(0.55), fade(0)]}
          direction="down"
          style={[pe.none, { position: 'absolute', left: 0, right: 0, top: 0, height: h * 1.4 }]}
        />
        <View
          ref={ref}
          style={{
            position: 'absolute',
            left: u.gutter,
            right: u.gutter,
            top: 0,
            height: h,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, justifyContent: 'center' }}>
            <ProfileItem u={u} label={t.profiles.title} />
          </View>
          {SECTIONS.filter((x) => x.place !== 'end').map(item)}
          <View
            style={{ position: 'absolute', right: 0, top: 0, bottom: 0, flexDirection: 'row', alignItems: 'center' }}
          >
            {SECTIONS.filter((x) => x.place === 'end').map(item)}
            <Clock u={u} />
          </View>
        </View>
      </View>
    </FocusContext.Provider>
  );
}

/** A top bar item: the section shown an accent tint with accent ink; the focus a bone pill with ink, a slight growth
 *  and the ring. */
const BarItem = memo(function BarItem({
  section,
  label,
  active,
  iconOnly,
}: {
  section: Section;
  label: string;
  active: boolean;
  iconOnly: boolean;
}): ReactElement {
  const u = useUi();
  const onPress = useCallback(() => openSection(section), [section]);
  const { ref, focused, pressed, press } = usePress({ focusKey: menuKey(section.id), onPress });
  const lift = useLift(u, focused, pressed);
  const ink = focused ? color.ink : active ? color.accent : color.ash;
  const h = u.px(60);
  return (
    <Pressable
      ref={ref}
      onPress={press}
      accessibilityRole="tab"
      accessibilityLabel={label}
      aria-selected={active}
      testID={menuKey(section.id)}
      style={{ marginHorizontal: u.px(6) }}
    >
      <MotionView
        style={[
          {
            height: h,
            minWidth: h,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: iconOnly ? 0 : u.px(22),
            borderRadius: u.radius.control,
            backgroundColor: focused ? color.bone : active ? tint(0.14) : 'transparent',
          },
          lift as object,
        ]}
      >
        <Icon name={section.icon} size={u.px(28)} color={ink} />
        {iconOnly ? null : (
          <Text
            variant="body"
            numberOfLines={1}
            style={{ color: ink, marginLeft: u.px(12), fontWeight: active || focused ? '700' : '500' }}
          >
            {label}
          </Text>
        )}
        <Ring u={u} radius={u.radius.control} on={focused} />
      </MotionView>
    </Pressable>
  );
});

/** The profile in use, as a round avatar: OK opens the profile picker. */
function ProfileItem({ u, label }: { u: Ui; label: string }): ReactElement | null {
  const me = useProfiles((s) => s.list.find((p) => p.id === s.current));
  const { ref, focused, press } = usePress({ focusKey: 'menu-profile', onPress: () => profiles.pick('closable') });
  const d = u.px(56);
  if (!me) return null;
  return (
    <Pressable ref={ref} onPress={press} accessibilityRole="button" accessibilityLabel={label} testID="menu-profile">
      <View style={{ width: d, height: d, borderRadius: d / 2, overflow: 'hidden' }}>
        <Avatar profile={me} size={d} />
      </View>
      <Ring u={u} radius={d / 2} on={focused} />
    </Pressable>
  );
}

/** The time, as the bar's last thing (minutes: one render a minute). */
function Clock({ u }: { u: Ui }): ReactElement {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const tick = (): void => {
      setNow(new Date());
      t = setTimeout(tick, 60_000 - (Date.now() % 60_000));
    };
    t = setTimeout(tick, 60_000 - (Date.now() % 60_000));
    return () => clearTimeout(t);
  }, []);
  const lang = useLang();
  return (
    <Text variant="body" tone="ash" style={{ marginLeft: u.px(24) }} testID="menu-clock">
      {formatTime(now.getTime() / 1000, lang)}
    </Text>
  );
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
        borderRadius: u.radius.control,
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
      <Ring u={u} radius={u.radius.control} on={focused} />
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
  const tab = active ? tabOf(sectionOf(active), c.four) : undefined;
  // A tab that shows two sections (Series in Movies' on an iPhone) is named and opened as the one seen last.
  const recent = useNav((s) => s.recent);
  const shown = phoneTabs(c).map((s) => ({ tab: s.id, s: shownIn(s.id, recent, c.four) }));
  if (c.tabs === 'm3') return <M3Tabs c={c} tab={tab} shown={shown} inset={insets.bottom} />;
  return <DockTabs c={c} tab={tab} shown={shown} inset={insets.bottom} />;
}

type Shown = ReadonlyArray<{ tab: SectionId; s: Section }>;

/** One tab: its icon and its short name. The bars give it its size and what marks the chosen one. */
function TabButton({
  tab,
  s,
  on,
  style,
  children,
}: {
  tab: SectionId;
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
      testID={menuKey(tab)}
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
function M3Tabs({
  c,
  tab,
  shown,
  inset,
}: {
  c: Chrome;
  tab: SectionId | undefined;
  shown: Shown;
  inset: number;
}): ReactElement {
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
      {shown.map(({ tab: id, s }) => {
        const on = id === tab;
        return (
          <TabButton
            key={id}
            tab={id}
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
function DockTabs({
  c,
  tab,
  shown,
  inset,
}: {
  c: Chrome;
  tab: SectionId | undefined;
  shown: Shown;
  inset: number;
}): ReactElement {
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
        {shown.map(({ tab: id, s }) => {
          const on = id === tab;
          return (
            <TabButton
              key={id}
              tab={id}
              s={s}
              on={on}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
            >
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
