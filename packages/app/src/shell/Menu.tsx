// The section menu. Wide screens: a slim rail of icons on the left that opens with labels while it has the focus:
// Search (everything) at the top, the main sections in the middle, Settings at the bottom. Phones: a bar of five tabs
// and, apart from it, the round button that searches everything, drawn as the device draws its own (glass on iOS 26,
// Material 3 on Android).
import { memo, useCallback, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { Gradient, Surface } from '../platform';
import { useStrings } from '../i18n';
import { nav } from '../nav';
import { Icon } from '../ui/Icon';
import { MotionView, useFrom } from '../ui/motion';
import { Pressable, Ring, usePress } from '../ui/press';
import { DOCK_EDGE, color, dim, fade, motion, useChrome, useUi, veil, type Chrome, type Ui } from '../ui/theme';
import { Text } from '../ui/Text';
import { PHONE_TABS, SEARCH, SECTIONS, menuKey, type Section, type SectionId } from './sections';
import { shellStrings } from './strings';

/** react-native-web applies pointerEvents from created styles. */
const pe = StyleSheet.create({ none: { pointerEvents: 'none' } });

function go(s: Section): void {
  const { stack } = nav.getState();
  const root = stack[0]!;
  if (stack.length === 1 && root.screen === s.screen && (root.params.type ?? '') === (s.params?.type ?? '')) return;
  nav.reset(s.screen, s.params);
}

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
            paddingTop: u.px(72),
            paddingBottom: u.px(64),
          }}
        >
          {/* Three groups in one focus box: Up and Down walk them in SECTIONS order. */}
          {SECTIONS.filter((x) => x.place === 'search').map(item)}
          <View style={{ flex: 1, justifyContent: 'center' }}>{SECTIONS.filter((x) => !x.place).map(item)}</View>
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
  const onPress = useCallback(() => go(section), [section]);
  const { ref, focused, press } = usePress({ focusKey: menuKey(section.id), onPress });
  const tint = focused || active ? color.bone : color.ash;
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
        backgroundColor: focused ? veil(0.12) : 'transparent',
        width: open ? u.railOpen - u.px(36) : u.rail - u.px(36),
      }}
    >
      <Icon name={section.icon} size={icon} color={tint} />
      {open ? <RailLabel u={u} label={label} tint={tint} active={active} /> : null}
      {active && !open ? (
        <View
          style={{
            position: 'absolute',
            left: (u.rail - u.px(36)) / 2 - u.px(3),
            bottom: u.px(8),
            width: u.px(6),
            height: u.px(6),
            borderRadius: 999,
            backgroundColor: color.bone,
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
        style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: u.railOpen, backgroundColor: fade(0.96) }}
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

/** The phone bar, drawn the device's way (`useChrome().tabs`) with the same five tabs and the round button that
 *  searches everything:
 *  - 'float' (iOS 26): a glass capsule floating over the content above the home indicator, and a detached glass circle;
 *  - 'm3' (Android): a Material 3 navigation bar across the bottom, with a pill behind the chosen icon and a tonal
 *    search circle at its end;
 *  - 'dock' (older iOS, the web): a pill and a circle 12 pt apart above the home indicator, on the page colour. */
function Tabs({ active }: { active: SectionId | undefined }): ReactElement {
  const c = useChrome();
  const insets = useSafeAreaInsets();
  const tab = SECTIONS.find((x) => x.id === active)?.phoneTab ?? active;
  if (c.tabs === 'float') return <FloatTabs c={c} tab={tab} bottom={c.tabBottom(insets.bottom)} />;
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
      onPress={() => go(s)}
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

function TabLabel({
  s,
  on,
  size,
  weight,
}: {
  s: Section;
  on: boolean;
  size: number;
  weight: '500' | '600';
}): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings);
  return (
    <Text
      numberOfLines={1}
      style={{
        fontSize: size,
        lineHeight: Math.round(size * 1.3),
        color: on ? color.bone : color.ash,
        fontFamily: u.type.caption.fontFamily,
        fontWeight: on ? '700' : weight,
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
      onPress={() => go(SEARCH)}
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
          borderColor: on ? color.bone : 'transparent',
        },
        style,
      ]}
    >
      <Icon name={SEARCH.icon} size={24} color={color.bone} />
    </Pressable>
  );
}

const scheme = (): 'dark' | 'light' => (color.dark ? 'dark' : 'light');

/** iOS 26: the content scrolls under the glass; the capsule ends 8 pt before the detached search circle. */
function FloatTabs({ c, tab, bottom }: { c: Chrome; tab: SectionId | undefined; bottom: number }): ReactElement {
  const h = c.tabHeight;
  return (
    <>
      <Surface
        fill={c.colors.chrome}
        scheme={scheme()}
        style={{
          position: 'absolute',
          left: 16,
          right: 16 + h + 8,
          bottom,
          height: h,
          borderRadius: h / 2,
          flexDirection: 'row',
          paddingHorizontal: 2,
          zIndex: 10,
        }}
        testID="tabs"
      >
        {PHONE_TABS.map((s) => {
          const on = s.id === tab;
          return (
            <TabButton key={s.id} s={s} on={on} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              {on ? (
                <View
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: 4,
                    bottom: 4,
                    borderRadius: h / 2 - 4,
                    backgroundColor: veil(0.14),
                  }}
                  testID="tabs-indicator"
                />
              ) : null}
              <Icon name={s.icon} size={24} color={on ? color.bone : color.ash} />
              <View style={{ marginTop: 2 }}>
                <TabLabel s={s} on={on} size={10} weight="600" />
              </View>
            </TabButton>
          );
        })}
      </Surface>
      <Surface
        fill={c.colors.chrome}
        scheme={scheme()}
        interactive
        style={{ position: 'absolute', right: 16, bottom, width: h, height: h, borderRadius: h / 2, zIndex: 10 }}
      >
        <SearchButton on={tab === SEARCH.id} size={h} />
      </Surface>
    </>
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
      {PHONE_TABS.map((s) => {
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
              <Icon name={s.icon} size={24} color={on ? color.bone : color.ash} />
            </View>
            <View style={{ marginTop: 4 }}>
              <TabLabel s={s} on={on} size={12} weight="500" />
            </View>
          </TabButton>
        );
      })}
      <SearchButton on={tab === SEARCH.id} size={48} style={{ marginLeft: 4, backgroundColor: c.colors.indicator }} />
    </View>
  );
}

/** Older iOS and the web: a pill of five tabs and the search circle, on the page colour above the home indicator. */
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
          marginRight: 12,
        }}
      >
        {PHONE_TABS.map((s) => {
          const on = s.id === tab;
          return (
            <TabButton key={s.id} s={s} on={on} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={s.icon} size={22} color={on ? color.bone : color.ash} />
              <View style={{ marginTop: 3 }}>
                <TabLabel s={s} on={on} size={11} weight="500" />
              </View>
            </TabButton>
          );
        })}
      </View>
      <SearchButton on={tab === SEARCH.id} size={h} style={{ backgroundColor: c.colors.chrome }} />
    </View>
  );
}
