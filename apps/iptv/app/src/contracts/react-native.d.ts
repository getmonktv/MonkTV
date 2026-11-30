// Local type declarations for the 'react-native' module as the app uses it through react-native-web 0.21.4, which ships
// no TypeScript types. tsconfig maps 'react-native' here (paths); bundlers alias it to react-native-web at build time.
// Only the subset the shared app code and @legendapp/list's types use; extend here (w0-owned) when a screen needs more.
declare module 'react-native' {
  import type * as React from 'react';

  // ── Styles ────────────────────────────────────────────────────────────────
  export type ColorValue = string;
  export type DimensionValue = number | string;
  /** Style objects are kept open: react-native-web accepts RN style keys plus a few web extras. */
  export interface ViewStyle { [key: string]: unknown }
  export interface TextStyle extends ViewStyle {}
  export interface ImageStyle extends ViewStyle {}
  export type StyleProp<T> = T | readonly StyleProp<T>[] | false | null | undefined;
  export interface Insets { top?: number; left?: number; bottom?: number; right?: number }

  export const StyleSheet: {
    create<T extends { [key: string]: ViewStyle | TextStyle | ImageStyle }>(styles: T): T;
    flatten<T extends ViewStyle>(style: StyleProp<T>): T;
    compose<T extends ViewStyle>(a: StyleProp<T>, b: StyleProp<T>): StyleProp<T>;
    readonly hairlineWidth: number;
    readonly absoluteFill: ViewStyle;
    readonly absoluteFillObject: ViewStyle;
  };

  // ── Events ────────────────────────────────────────────────────────────────
  export interface NativeSyntheticEvent<T> {
    nativeEvent: T; currentTarget: unknown; target: unknown; timeStamp: number;
    preventDefault(): void; stopPropagation(): void;
  }
  export interface LayoutRectangle { x: number; y: number; width: number; height: number }
  export type LayoutChangeEvent = NativeSyntheticEvent<{ layout: LayoutRectangle }>;
  export interface NativeScrollEvent {
    contentOffset: { x: number; y: number }; contentSize: { width: number; height: number };
    layoutMeasurement: { width: number; height: number }; contentInset?: Insets; zoomScale?: number;
  }
  export type GestureResponderEvent = NativeSyntheticEvent<{ pageX?: number; pageY?: number; locationX?: number; locationY?: number }>;
  export type FocusEvent = NativeSyntheticEvent<{ target?: unknown }>;
  export type KeyboardEvent = NativeSyntheticEvent<{ key: string; keyCode?: number }>;

  // ── Props ─────────────────────────────────────────────────────────────────
  export type AccessibilityRole =
    | 'none' | 'button' | 'link' | 'search' | 'image' | 'text' | 'adjustable' | 'header' | 'summary' | 'list' | 'listitem'
    | 'menu' | 'menuitem' | 'tab' | 'tablist' | 'checkbox' | 'switch' | 'progressbar' | 'dialog' | 'grid' | 'region';
  interface CommonProps {
    testID?: string;
    nativeID?: string;
    id?: string;
    accessible?: boolean;
    accessibilityLabel?: string;
    accessibilityRole?: AccessibilityRole;
    role?: string;
    focusable?: boolean;
    tabIndex?: 0 | -1;
    onLayout?: (e: LayoutChangeEvent) => void;
    onFocus?: (e: FocusEvent) => void;
    onBlur?: (e: FocusEvent) => void;
    dataSet?: Record<string, string | number | boolean>;
    [aria: `aria-${string}`]: string | number | boolean | undefined;
  }
  export interface ViewProps extends CommonProps {
    children?: React.ReactNode;
    style?: StyleProp<ViewStyle>;
    pointerEvents?: 'auto' | 'none' | 'box-none' | 'box-only';
    hitSlop?: Insets | number;
    collapsable?: boolean;
    onKeyDown?: (e: KeyboardEvent) => void;
    onStartShouldSetResponder?: (e: GestureResponderEvent) => boolean;
    onMoveShouldSetResponder?: (e: GestureResponderEvent) => boolean;
    onResponderTerminationRequest?: (e: GestureResponderEvent) => boolean;
    onResponderGrant?: (e: GestureResponderEvent) => void;
    onResponderMove?: (e: GestureResponderEvent) => void;
    onResponderRelease?: (e: GestureResponderEvent) => void;
    onResponderTerminate?: (e: GestureResponderEvent) => void;
  }
  export interface TextProps extends CommonProps {
    children?: React.ReactNode;
    style?: StyleProp<TextStyle>;
    numberOfLines?: number;
    selectable?: boolean;
    onPress?: (e: GestureResponderEvent) => void;
  }
  export type ImageSourcePropType = number | { uri: string; width?: number; height?: number; headers?: Record<string, string> } | readonly { uri: string; width?: number; height?: number }[];
  export interface ImageProps extends CommonProps {
    source: ImageSourcePropType;
    defaultSource?: ImageSourcePropType;
    style?: StyleProp<ImageStyle>;
    resizeMode?: 'cover' | 'contain' | 'stretch' | 'repeat' | 'center';
    blurRadius?: number;
    draggable?: boolean;
    onLoad?: (e: NativeSyntheticEvent<{ source?: { width: number; height: number; uri: string } }>) => void;
    onError?: (e: NativeSyntheticEvent<{ error?: unknown }>) => void;
    onLoadEnd?: () => void;
  }
  export interface PressableStateCallbackType { pressed: boolean; focused?: boolean; hovered?: boolean }
  export interface PressableProps extends Omit<ViewProps, 'style' | 'children'> {
    children?: React.ReactNode | ((state: PressableStateCallbackType) => React.ReactNode);
    style?: StyleProp<ViewStyle> | ((state: PressableStateCallbackType) => StyleProp<ViewStyle>);
    disabled?: boolean;
    delayLongPress?: number;
    onPress?: (e: GestureResponderEvent) => void;
    onPressIn?: (e: GestureResponderEvent) => void;
    onPressOut?: (e: GestureResponderEvent) => void;
    onLongPress?: (e: GestureResponderEvent) => void;
    onHoverIn?: (e: GestureResponderEvent) => void;
    onHoverOut?: (e: GestureResponderEvent) => void;
  }
  export interface TextInputProps extends CommonProps {
    style?: StyleProp<TextStyle>;
    value?: string;
    defaultValue?: string;
    placeholder?: string;
    placeholderTextColor?: ColorValue;
    secureTextEntry?: boolean;
    autoFocus?: boolean;
    editable?: boolean;
    maxLength?: number;
    multiline?: boolean;
    autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
    autoCorrect?: boolean;
    autoComplete?: string;
    inputMode?: 'none' | 'text' | 'decimal' | 'numeric' | 'tel' | 'search' | 'email' | 'url';
    keyboardType?: 'default' | 'email-address' | 'numeric' | 'phone-pad' | 'number-pad' | 'decimal-pad' | 'url';
    returnKeyType?: 'done' | 'go' | 'next' | 'search' | 'send';
    onChangeText?: (text: string) => void;
    onSubmitEditing?: (e: NativeSyntheticEvent<{ text: string }>) => void;
    onKeyPress?: (e: KeyboardEvent) => void;
  }
  export interface ScrollViewProps extends ViewProps {
    horizontal?: boolean | null;
    contentContainerStyle?: StyleProp<ViewStyle>;
    contentOffset?: { x: number; y: number };
    onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
    onContentSizeChange?: (w: number, h: number) => void;
    onMomentumScrollEnd?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
    scrollEventThrottle?: number;
    scrollEnabled?: boolean;
    showsVerticalScrollIndicator?: boolean;
    showsHorizontalScrollIndicator?: boolean;
    keyboardShouldPersistTaps?: boolean | 'always' | 'never' | 'handled';
    inverted?: boolean;
    refreshControl?: React.ReactElement;
    maintainVisibleContentPosition?: { minIndexForVisible: number; autoscrollToTopThreshold?: number } | null;
  }
  export interface ActivityIndicatorProps extends ViewProps { animating?: boolean; color?: ColorValue; size?: 'small' | 'large' | number }

  // ── Components (classes so each name is usable as a value and as an instance type) ──
  export class View extends React.Component<ViewProps> {
    focus(): void; blur(): void;
    measureInWindow(cb: (x: number, y: number, width: number, height: number) => void): void;
  }
  export class Text extends React.Component<TextProps> {}
  export class Image extends React.Component<ImageProps> {
    static prefetch(url: string): Promise<boolean>;
    static getSize(url: string, ok: (w: number, h: number) => void, fail?: (e: unknown) => void): void;
  }
  export class Pressable extends React.Component<PressableProps> { focus(): void; blur(): void }
  export class TextInput extends React.Component<TextInputProps> { focus(): void; blur(): void; clear(): void; isFocused(): boolean }
  export interface ScrollResponderMixin { scrollResponderScrollTo?(x?: number, y?: number, animated?: boolean): void }
  export class ScrollView extends React.Component<ScrollViewProps> {
    scrollTo(o?: { x?: number; y?: number; animated?: boolean }): void;
    scrollToEnd(o?: { animated?: boolean }): void;
    getScrollResponder(): ScrollResponderMixin;
    getScrollableNode(): unknown;
    getInnerViewNode(): unknown;
    flashScrollIndicators(): void;
  }
  export type ScrollViewComponent = typeof ScrollView;
  export class ActivityIndicator extends React.Component<ActivityIndicatorProps> {}

  // ── APIs ──────────────────────────────────────────────────────────────────
  export type PlatformOSType = 'ios' | 'android' | 'macos' | 'windows' | 'web' | 'native';
  export const Platform: {
    readonly OS: PlatformOSType;
    readonly Version: number | string;
    readonly isTV: boolean;
    select<T>(spec: { [os in PlatformOSType | 'default']?: T }): T;
  };
  export interface ScaledSize { width: number; height: number; scale: number; fontScale: number }
  export const Dimensions: {
    get(dim: 'window' | 'screen'): ScaledSize;
    addEventListener(type: 'change', cb: (d: { window: ScaledSize; screen: ScaledSize }) => void): { remove(): void };
  };
  export function useWindowDimensions(): ScaledSize;
  export const PixelRatio: { get(): number; getFontScale(): number; getPixelSizeForLayoutSize(n: number): number; roundToNearestPixel(n: number): number };
  export type AppStateStatus = 'active' | 'background' | 'inactive' | 'unknown' | 'extension';
  export const AppState: {
    readonly currentState: AppStateStatus;
    addEventListener(type: 'change', cb: (s: AppStateStatus) => void): { remove(): void };
  };
  export const AppRegistry: {
    registerComponent(key: string, getComponent: () => React.ComponentType<object>): string;
    runApplication(key: string, params: { rootTag: unknown; initialProps?: object }): void;
  };
}
