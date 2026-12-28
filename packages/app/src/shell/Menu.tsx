// The section menu the app draws (an iPhone's is the system's: platform `Tabs`). Wide screens: a slim rail of icons on
// the left that opens with labels while it has the focus, in one group at its middle: Search (everything), the main
// sections, Settings (docs/design.md › Rail: icons in glyph, the focus a solid fill with the ring, the section shown in
// the text colour with a brush mark beside it). In the Cards layout a bar along the top instead: the profile's
// avatar on its left (it opens "Who's watching?"), the same items as pills of an icon and a label in its middle,
// Settings an icon on its right beside the clock. Phones: a bar of four tabs (Home, Browse, TV, Library; Settings is
// Home's gear) and, apart from it, the round button of Search (Material 3 on Android, the dock elsewhere), as iOS 26
// sets its search tab apart. Search starts from the page shown (`openSection`).
import { memo, useCallback, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { formatTime, useLang, useStrings } from '../i18n';
import { Brush } from '../ui/Brush';
import { Icon } from '../ui/Icon';
import { MotionView, useFrom, useLift } from '../ui/motion';
import { Pressable, Ring, usePress } from '../ui/press';
import { DOCK_EDGE, color, font, motion, pe, tabular, useChrome, useUi, type Chrome, type Ui } from '../ui/theme';
import { Fade } from '../ui/HeroArt';
import { Text } from '../ui/Text';
import { SEARCH, SECTIONS, menuKey, openSection, phoneTab, phoneTabs, type Section, type SectionId } from './sections';
import { useDownloading } from '../play';
import { profiles, useProfiles } from '../state';
import { Avatar } from './Avatar';
import { topBarHeight, useCards, useMinute } from './screen';
import { shellStrings } from './strings';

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
  // Where the words do not all fit between the avatar and the clock, only the section shown has its own.
  const narrow = u.width < u.px(1800);
  const item = (sec: Section): ReactElement => (
    <BarItem
      key={sec.id}
      section={sec}
      label={t.sections[sec.id]}
      active={sec.id === active}
      iconOnly={sec.place === 'end' || (narrow && sec.id !== active)}
    />
  );
  return (
    <FocusContext.Provider value={focusKey}>
      <View
        style={[pe.boxNone, { position: 'absolute', left: 0, top: 0, right: 0, height: h, zIndex: 10 }]}
        testID="menu"
      >
        <Fade edge="top" size={h * 1.4} />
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

/** A section's icon; the Library's has a dot while something downloads, which is where it goes. */
function SectionIcon({ s, size, tint }: { s: Section; size: number; tint: string }): ReactElement {
  const dot = useDownloading() && s.id === 'library';
  const d = Math.round(size / 3);
  return (
    <View>
      <Icon name={s.icon} size={size} color={tint} />
      {dot ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            right: -d / 2,
            width: d,
            height: d,
            borderRadius: d / 2,
            backgroundColor: tint,
          }}
          testID="menu-downloading"
        />
      ) : null}
    </View>
  );
}

/** A top bar item, as a chip: the section shown selected (washHi with a 1.5 px text edge); the focus a solid pill with
 *  onSolid ink, a slight growth and the ring. */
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
  const { ref, focused, pressed, press, onHoverIn, onHoverOut } = usePress({ focusKey: menuKey(section.id), onPress });
  const lift = useLift(u, focused, pressed);
  const ink = focused ? color.onSolid : active ? color.bone : color.ash;
  const h = u.px(60);
  return (
    <Pressable
      ref={ref}
      onPress={press}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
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
            backgroundColor: focused ? color.solid : active ? color.cardFocus : 'transparent',
            borderWidth: 1.5,
            borderColor: active && !focused ? color.bone : 'transparent',
          },
          lift as object,
        ]}
      >
        <SectionIcon s={section} size={u.px(28)} tint={ink} />
        {iconOnly ? null : (
          <Text variant="body" numberOfLines={1} style={[{ color: ink, marginLeft: u.px(12) }, font('600')]}>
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
  const { ref, focused, press, onHoverIn, onHoverOut } = usePress({
    focusKey: 'menu-profile',
    onPress: () => profiles.pick('closable'),
  });
  const d = u.px(56);
  if (!me) return null;
  return (
    <Pressable
      ref={ref}
      onPress={press}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID="menu-profile"
    >
      <Avatar profile={me} size={d} round />
      <Ring u={u} radius={d / 2} on={focused} />
    </Pressable>
  );
}

/** The time, as the bar's last thing (minutes: one render a minute). */
function Clock({ u }: { u: Ui }): ReactElement {
  const now = useMinute();
  const lang = useLang();
  return (
    <Text variant="body" tone="ash" style={[tabular, { marginLeft: u.px(24) }]} testID="menu-clock">
      {formatTime(now, lang)}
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
  const item = (sec: Section): ReactElement => (
    <RailItem
      key={sec.id}
      section={sec}
      label={t.sections[sec.id]}
      active={sec.id === active}
      open={open}
      height={itemH}
    />
  );
  return (
    <FocusContext.Provider value={focusKey}>
      {/* Open: the screen steps back, and the labels sit on the page colour, never on the screen's text. */}
      {open ? <RailCover u={u} /> : null}
      <View
        style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: open ? u.railOpen : u.rail, zIndex: 10 }}
        testID="menu"
      >
        {/* It softens what scrolls under the rail; TV's and Sport's rows start right after it. */}
        {open ? null : <Fade edge="left" size={active === 'tv' || active === 'sports' ? u.rail : u.rail * 1.5} />}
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
  const { ref, focused, press, onHoverIn, onHoverOut } = usePress({ focusKey: menuKey(section.id), onPress });
  // The section shown: the text colour and a brush mark at the rail's edge; the focus: a solid pill and the ring.
  const ink = focused ? color.onSolid : active ? color.bone : color.glyph;
  const icon = u.px(34);
  return (
    <Pressable
      ref={ref}
      onPress={press}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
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
        backgroundColor: focused ? color.solid : 'transparent',
        width: open ? u.railOpen - u.px(36) : u.rail - u.px(36),
      }}
    >
      <SectionIcon s={section} size={icon} tint={ink} />
      {open ? <RailLabel u={u} label={label} tint={ink} /> : null}
      {active ? (
        <View style={{ position: 'absolute', left: -u.px(18), top: (height - u.px(40)) / 2 }} testID="menu-current">
          <Brush kind="rail" width={u.px(6)} height={u.px(40)} color={color.bone} />
        </View>
      ) : null}
      <Ring u={u} radius={u.radius.control} on={focused} />
    </Pressable>
  );
});

/** The open rail: a surface panel over the cover, fading in. */
function RailCover({ u }: { u: Ui }): ReactElement {
  const enter = useFrom({ opacity: 0 }, motion.fastMs);
  return (
    <MotionView
      style={[pe.none, { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 9 }, enter as object]}
    >
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color.cover }]} />
      <View
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          width: u.railOpen,
          backgroundColor: color.stone,
          borderRightWidth: 1,
          borderColor: color.hairline,
        }}
      />
    </MotionView>
  );
}

function RailLabel({ u, label, tint }: { u: Ui; label: string; tint: string }): ReactElement {
  const enter = useFrom({ opacity: 0 }, motion.fastMs);
  return (
    <MotionView style={enter as object}>
      <Text variant="heading" numberOfLines={1} style={[{ color: tint, marginLeft: u.px(24) }, font('600')]}>
        {label}
      </Text>
    </MotionView>
  );
}

/** The phone bar, drawn the device's way (`useChrome().tabs`) with the same four tabs and the round button of
 *  Search:
 *  - 'm3' (Android): a Material 3 navigation bar across the bottom, with a pill behind the chosen icon and a tonal
 *    search circle at its end;
 *  - 'dock' (the web, iPhones before iOS 26.1): a pill and a circle 12 pt apart above the home indicator, on the
 *    page colour. */
function Tabs({ active }: { active: SectionId | undefined }): ReactElement {
  const c = useChrome();
  const p: BarProps = { c, tab: phoneTab(active), shown: phoneTabs(c), inset: useSafeAreaInsets().bottom };
  return c.tabs === 'm3' ? <M3Tabs {...p} /> : <DockTabs {...p} />;
}

interface BarProps {
  c: Chrome;
  tab: SectionId | undefined;
  shown: readonly Section[];
  inset: number;
}

/** One tab: its icon and its short name. The bars give it its size and what marks the chosen one. */
function TabButton({ s, on, style, children }: { s: Section; on: boolean; style: object; children: ReactNode }) {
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
  const t = useStrings(shellStrings);
  return (
    <Text
      numberOfLines={1}
      style={{
        fontSize: size,
        lineHeight: Math.round(size * 1.3),
        color: on ? color.bone : color.ash,
        ...font('600'),
      }}
    >
      {t.sections[s.id]}
    </Text>
  );
}

/** Search's button: a circle of `size` apart from the tabs, ringed while Search is the section shown. */
function SearchButton({ on, size, style }: { on: boolean; size: number; style?: object }): ReactElement {
  const t = useStrings(shellStrings);
  return (
    <Pressable
      onPress={() => openSection(SEARCH)}
      accessibilityRole="tab"
      accessibilityLabel={t.sections.search}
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
          borderWidth: 1.5,
          borderColor: on ? color.bone : color.hairline,
        },
        style,
      ]}
    >
      <Icon name={SEARCH.icon} size={24} color={color.bone} />
    </Pressable>
  );
}

/** Android: the Material 3 navigation bar, 64 dp over the gesture area, in the chrome colour. */
function M3Tabs({ c, tab, shown, inset }: BarProps): ReactElement {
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
        backgroundColor: color.stone,
        zIndex: 10,
      }}
      testID="tabs"
    >
      {shown.map((s) => {
        const on = s.id === tab;
        return (
          <TabButton
            key={s.id}
            s={s}
            on={on}
            style={{ flex: 1, height: c.tabHeight, alignItems: 'center', justifyContent: 'center' }}
          >
            <View
              // Android would drop it while transparent, then draw it without its round corners.
              collapsable={false}
              style={{
                width: 56,
                height: 32,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? color.cardFocus : 'transparent',
              }}
              {...(on ? { testID: 'tabs-indicator' } : {})}
            >
              <SectionIcon s={s} size={24} tint={on ? color.bone : color.ash} />
            </View>
            <View style={{ marginTop: 4, alignItems: 'center' }}>
              <TabLabel s={s} on={on} size={12} />
              <Brush kind="tab" width={18} height={4} color={on ? color.bone : 'transparent'} />
            </View>
          </TabButton>
        );
      })}
      <SearchButton on={tab === SEARCH.id} size={48} style={{ marginLeft: 4, backgroundColor: color.cardFocus }} />
    </View>
  );
}

/** The web and iPhones before iOS 26.1: a pill of the tabs and the search circle, on the page colour above the home
 *  indicator. */
function DockTabs({ c, tab, shown, inset }: BarProps): ReactElement {
  const h = c.tabHeight;
  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        flexDirection: 'row',
        justifyContent: 'center',
        paddingHorizontal: 16,
        paddingBottom: inset || DOCK_EDGE,
        zIndex: 10,
      }}
      testID="tabs"
    >
      <View
        style={{
          flex: 1,
          // On a tablet the thumbs reach the whole of it.
          maxWidth: 440,
          height: h,
          flexDirection: 'row',
          borderRadius: h / 2,
          backgroundColor: color.stone,
          borderWidth: 1,
          borderColor: color.hairline,
          marginRight: 12,
        }}
      >
        {shown.map((s) => {
          const on = s.id === tab;
          return (
            <TabButton key={s.id} s={s} on={on} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <SectionIcon s={s} size={22} tint={on ? color.bone : color.ash} />
              <View style={{ marginTop: 3, alignItems: 'center' }}>
                <TabLabel s={s} on={on} size={11} />
                <Brush kind="tab" width={18} height={4} color={on ? color.bone : 'transparent'} />
              </View>
            </TabButton>
          );
        })}
      </View>
      <SearchButton on={tab === SEARCH.id} size={h} style={{ backgroundColor: color.stone }} />
    </View>
  );
}
