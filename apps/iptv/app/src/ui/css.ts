// The few styles whose names differ between react-native-web and React Native (css.native.ts).
import type { ViewStyle } from 'react-native';

/** A dark shadow under text on artwork or video. */
export const textShadow = (y: number, blur: number): ViewStyle => ({ textShadow: `0 ${y}px ${blur}px rgba(0,0,0,.9)` });
/** The focus is drawn by the app, not by the browser. */
export const noOutline: ViewStyle = { outlineStyle: 'none' };
