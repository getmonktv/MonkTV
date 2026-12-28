// iPhone's tab bar on iOS 26.1+ (tabs.ios.tsx loads it only there): react-native-screens' Tabs, a UITabBarController
// in Liquid Glass. The bar minimizes while the content scrolls down; a tab marked `search` is the system's search tab
// (UISearchTab with the system's search item), apart at the bar's end on iOS 26 (on iOS 27 a search tab detaches only
// with a native header search bar, which the app has not: it is the prominent tab instead). Every
// background is clear, so the one VideoSurface under the app shows through (Live, the Guide, the player). Each tab gets
// its own safe area: its bottom includes the bar, so content ends above it and scrolls under it. Opened tabs stay
// mounted inside a hidden Activity (no effects: no focus, key or video box), so each keeps its pages and only the shown
// one can open anything.
import { Activity, useCallback, useMemo, useState, type ReactNode } from 'react';
import type { NativeSyntheticEvent } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Tabs as Native, type TabSelectedEvent } from 'react-native-screens';
import type { TabsProps } from '../types';
import { iosAtLeast } from './ui';

const CLEAR = { backgroundColor: 'transparent' } as const;
const FILL = { flex: 1 } as const;
/** A tap on the shown tab goes to its root through onSelect, as everywhere else; the system adds nothing (its scroll
 *  to top would pick the first scroll view it finds: a row, or the hero). */
const EFFECTS = { repeatedTabSelection: { popToRoot: false, scrollToTop: false } } as const;
const PROMINENT = iosAtLeast(27);

export default function SystemTabs(p: TabsProps): ReactNode {
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set([p.selected]));
  if (!opened.has(p.selected)) setOpened(new Set(opened).add(p.selected));
  // The last state the bar confirmed: a request built on it is never taken for a stale one.
  const [base, setBase] = useState(0);
  const { onSelect } = p;
  const onTabSelected = useCallback(
    (e: NativeSyntheticEvent<TabSelectedEvent>) => {
      const { selectedScreenKey, provenance, actionOrigin } = e.nativeEvent;
      setBase(provenance);
      if (actionOrigin !== 'programmatic-js') onSelect(selectedScreenKey);
    },
    [onSelect],
  );
  const request = useMemo(() => ({ selectedScreenKey: p.selected, baseProvenance: base }), [p.selected, base]);
  const search = p.tabs.find((t) => t.search)?.id;
  const appearance = useMemo(() => {
    const badge = { tabBarItemBadgeBackgroundColor: p.tint };
    return { stacked: { normal: badge, selected: badge } };
  }, [p.tint]);
  const ios = useMemo(
    () => ({
      tabBarTintColor: p.tint,
      tabBarMinimizeBehavior: 'onScrollDown' as const,
      ...(search && PROMINENT ? { prominentScreenKey: search } : {}),
    }),
    [p.tint, search],
  );
  return (
    <Native.Host
      navStateRequest={request}
      onTabSelected={onTabSelected}
      tabBarHidden={p.hidden}
      colorScheme={p.scheme}
      nativeContainerStyle={CLEAR}
      ios={ios}
    >
      {p.tabs.map((t) => (
        <Native.Screen
          key={t.id}
          screenKey={t.id}
          title={t.title}
          style={CLEAR}
          tabBarItemTestID={t.testID}
          tabBarItemAccessibilityLabel={t.label}
          specialEffects={EFFECTS}
          // No digit: a dot in the tint (an empty string is no badge at all).
          badgeValue={t.dot ? ' ' : undefined}
          ios={{
            // The search tab: the system's magnifier item (UISearchTab), detached at the bar's end.
            ...(t.search
              ? { systemItem: 'search' as const, role: 'search' as const }
              : { icon: { type: 'sfSymbol' as const, name: t.symbol } }),
            standardAppearance: appearance,
            // The app keeps clear of the bars itself (React Native's 'never'); UIKit's 'automatic' would add them twice.
            overrideScrollViewContentInsetAdjustmentBehavior: false,
          }}
        >
          {opened.has(t.id) ? (
            <SafeAreaProvider style={FILL}>
              <Activity mode={t.id === p.selected ? 'visible' : 'hidden'}>{p.render(t.id)}</Activity>
            </SafeAreaProvider>
          ) : null}
        </Native.Screen>
      ))}
    </Native.Host>
  );
}
