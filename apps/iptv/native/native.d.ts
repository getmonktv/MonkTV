// What only the native files use of react-native(-tvos); the rest is in ../app/src/contracts/react-native.d.ts.
import type * as React from 'react';

declare module 'react-native' {
  interface Subscription { remove(): void }
  /** react-native-tvos. eventKeyAction: 0 = down, 1 = up, -1 = neither. */
  export interface TVEvent { eventType: string; eventKeyAction?: number }
  export const TVEventHandler: { addListener(cb: (e: TVEvent) => void): Subscription };
  export interface TVFocusGuideProps extends ViewProps { trapFocusUp?: boolean; trapFocusDown?: boolean; trapFocusLeft?: boolean; trapFocusRight?: boolean }
  export class TVFocusGuideView extends React.Component<TVFocusGuideProps> {}
  export interface ViewProps { hasTVPreferredFocus?: boolean; importantForAccessibility?: 'auto' | 'yes' | 'no' | 'no-hide-descendants' }
  export const BackHandler: { exitApp(): void; addEventListener(type: 'hardwareBackPress', cb: () => boolean): Subscription };
  export const Keyboard: { isVisible(): boolean; dismiss(): void; addListener(type: 'keyboardDidShow' | 'keyboardDidHide', cb: () => void): Subscription };
  export class StatusBar extends React.Component<{ hidden?: boolean; barStyle?: 'light-content' | 'dark-content' }> {}
  export const Linking: { openURL(url: string): Promise<void> };
}
