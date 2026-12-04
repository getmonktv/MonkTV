// iPhone on iOS 26.1+: the system's own tab bar (system-tabs.tsx), evaluated on its first render only, so its native
// module is looked up only where it is drawn. It holds four sections and Search (the app leaves Settings to Home): a
// compact bar shows five items, the search tab included, and puts the rest under a system "More" tab. Earlier iOS
// cannot set Search apart (react-native-screens builds the UISearchTab from 26.1), so the app draws its own bar there
// (the dock: the same four tabs and the search circle). iPad keeps the app's rail (its wide layout); Apple TV draws no
// tab bar.
import { createElement, lazy, Suspense } from 'react';
import { Platform as RN } from 'react-native';
import { SelectedTab } from '../common';
import type { TabsComponent } from '../types';
import { iosAtLeast, isPhone } from './ui';

declare const process: { env: { EXPO_PUBLIC_TV?: string } };
/** Apple TV builds (EXPO_PUBLIC_TV) leave react-native-screens out: Metro drops the import below. */
export const systemTabs = process.env.EXPO_PUBLIC_TV !== '1' && !RN.isTV && isPhone() && iosAtLeast(26, 1);
const System = process.env.EXPO_PUBLIC_TV !== '1' && systemTabs ? lazy(() => import('./system-tabs')) : undefined;
export const Tabs: TabsComponent = System
  ? (p) => createElement(Suspense, { fallback: null }, createElement(System, p))
  : SelectedTab;
