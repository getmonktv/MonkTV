// The section menu. Wide screens: a slim rail of icons on the left that opens with labels while it has the focus.
// Phones: bottom tabs.
import { memo, useCallback, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { Gradient } from '../platform';
import { useStrings } from '../i18n';
import { nav } from '../nav';
import { Icon } from '../ui/Icon';
import { Pressable, Ring, usePress } from '../ui/press';
import { color, scrim, useUi, veil } from '../ui/theme';
import { Text } from '../ui/Text';
import { SECTIONS, menuKey, type Section, type SectionId } from './sections';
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
  const fade = u.px(240);
  return (
    <FocusContext.Provider value={focusKey}>
      {/* Open: the screen steps back, and the labels sit on solid ink, never on the screen's text. */}
      {open ? (
        <View
          style={[
            pe.none,
            { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: scrim(0.7), zIndex: 9 },
          ]}
        />
      ) : null}
      <View
        style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: open ? u.railOpen : u.rail, zIndex: 10 }}
        testID="menu"
      >
        {open ? (
          <>
            <View
              style={[
                pe.none,
                { position: 'absolute', left: 0, top: 0, bottom: 0, width: u.railOpen, backgroundColor: scrim(0.96) },
              ]}
            />
            <Gradient
              colors={[scrim(0.96), scrim(0)]}
              direction="right"
              style={{ position: 'absolute', left: u.railOpen, top: 0, bottom: 0, width: fade }}
            />
          </>
        ) : (
          <Gradient
            colors={[scrim(0.9), scrim(0.5), scrim(0)]}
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
            justifyContent: 'center',
            paddingLeft: u.px(18),
          }}
        >
          {SECTIONS.map((s) => (
            <RailItem
              key={s.id}
              section={s}
              label={t.sections[s.id]}
              active={s.id === active}
              open={open}
              height={itemH}
            />
          ))}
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
      {open ? (
        <Text
          variant="heading"
          numberOfLines={1}
          style={{ color: tint, marginLeft: u.px(24), fontWeight: active ? '700' : '500' }}
        >
          {label}
        </Text>
      ) : null}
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

const TABS = SECTIONS.filter((s) => !s.phoneTab);

function Tabs({ active }: { active: SectionId | undefined }): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings);
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: u.tabs + insets.bottom,
        paddingBottom: insets.bottom,
        flexDirection: 'row',
        backgroundColor: scrim(0.97),
        borderTopWidth: 1,
        borderTopColor: veil(0.08),
        zIndex: 10,
      }}
      testID="tabs"
    >
      {TABS.map((s) => {
        const on = s.id === (SECTIONS.find((x) => x.id === active)?.phoneTab ?? active);
        return (
          <Pressable
            key={s.id}
            onPress={() => go(s)}
            accessibilityRole="tab"
            accessibilityLabel={t.sections[s.id]}
            aria-selected={on}
            testID={menuKey(s.id)}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
          >
            <Icon name={s.icon} size={22} color={on ? color.bone : color.ash} />
            <Text
              numberOfLines={1}
              style={{
                fontSize: 12,
                lineHeight: 15,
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
  );
}
