// The section menu. Wide screens: a slim rail of icons on the left that opens with labels while it has the focus:
// Search (everything) at the top, the main sections in the middle, Settings at the bottom. Phones: a bar of five tabs
// and, apart from it, the round button that searches everything.
import { memo, useCallback, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { Gradient } from '../platform';
import { useStrings } from '../i18n';
import { nav } from '../nav';
import { Icon } from '../ui/Icon';
import { MotionView, useFrom } from '../ui/motion';
import { Pressable, Ring, usePress } from '../ui/press';
import { DOCK_EDGE, color, dim, fade, motion, useChrome, useUi, veil, type Ui } from '../ui/theme';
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

/** The phone bar ('dock'): a pill of five tabs and, 12 pt apart, the round button that searches everything, above the
 *  home indicator. The float (iOS 26 glass) and m3 (Android) bars draw the same items. */
function Tabs({ active }: { active: SectionId | undefined }): ReactElement {
  const u = useUi();
  const c = useChrome();
  const t = useStrings(shellStrings);
  const insets = useSafeAreaInsets();
  const tab = SECTIONS.find((x) => x.id === active)?.phoneTab ?? active;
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
        paddingBottom: insets.bottom || DOCK_EDGE,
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
            <Pressable
              key={s.id}
              onPress={() => go(s)}
              accessibilityRole="tab"
              accessibilityLabel={t.sections[s.id]}
              aria-selected={on}
              testID={menuKey(s.id)}
              ripple="borderless"
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
            >
              <Icon name={s.icon} size={22} color={on ? color.bone : color.ash} />
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 11,
                  lineHeight: 14,
                  marginTop: 3,
                  color: on ? color.bone : color.ash,
                  fontFamily: u.type.caption.fontFamily,
                  fontWeight: on ? '700' : '500',
                }}
              >
                {t.tabs[s.id]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable
        onPress={() => go(SEARCH)}
        accessibilityRole="tab"
        accessibilityLabel={t.searchEverything}
        aria-selected={tab === SEARCH.id}
        testID={menuKey(SEARCH.id)}
        ripple="borderless"
        style={{
          width: h,
          height: h,
          borderRadius: h / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.colors.chrome,
          borderWidth: 2,
          borderColor: tab === SEARCH.id ? color.bone : 'transparent',
        }}
      >
        <Icon name={SEARCH.icon} size={24} color={color.bone} />
      </Pressable>
    </View>
  );
}
