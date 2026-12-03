// iPhone: the system's own tab bar (system-tabs.tsx), evaluated on its first render only, so its native module is
// looked up only where it is drawn. iPad keeps the app's rail (its wide layout); tvOS draws no tab bar.
import { createElement, lazy, Suspense } from 'react';
import { Platform as RN } from 'react-native';
import { SelectedTab } from '../common';
import type { TabsComponent } from '../types';
import { isPhone } from './ui';

export const systemTabs = !RN.isTV && isPhone();
const System = lazy(() => import('./system-tabs'));
export const Tabs: TabsComponent = systemTabs
  ? (p) => createElement(Suspense, { fallback: null }, createElement(System, p))
  : SelectedTab;
