// iPhone on iOS 26.1+: the system's own tab bar (system-tabs.tsx), evaluated on its first render only, so its native
// module is looked up only where it is drawn. It holds four sections and Search (the app leaves Settings to Home): a
// compact bar shows five items, the search tab included, and puts the rest under a system "More" tab. Earlier iOS
// cannot set Search apart (react-native-screens builds the UISearchTab from 26.1), so the app draws its own bar there
// (the dock: the same four tabs and the search circle). iPad keeps the app's rail (its wide layout); tvOS draws no
// tab bar.
import { createElement, lazy, Suspense } from 'react';
import { Platform as RN } from 'react-native';
import { SelectedTab } from '../common';
import type { TabsComponent } from '../types';
import { iosAtLeast, isPhone } from './ui';

export const systemTabs = !RN.isTV && isPhone() && iosAtLeast(26, 1);
const System = lazy(() => import('./system-tabs'));
export const Tabs: TabsComponent = systemTabs
  ? (p) => createElement(Suspense, { fallback: null }, createElement(System, p))
  : SelectedTab;
