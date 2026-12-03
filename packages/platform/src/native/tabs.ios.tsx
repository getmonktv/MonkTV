// iPhone on iOS 26.1+: the system's own tab bar (system-tabs.tsx), evaluated on its first render only, so its native
// module is looked up only where it is drawn. Earlier iOS cannot set Search apart (react-native-screens builds the
// UISearchTab from 26.1): five tabs and Search would put two of them under a system "More" tab, so the app draws its
// own bar there (the dock: five tabs and the search circle). iPad keeps the app's rail (its wide layout); tvOS draws
// no tab bar.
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
