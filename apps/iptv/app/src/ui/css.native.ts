import type { ViewStyle } from 'react-native';

export const textShadow = (y: number, blur: number): ViewStyle => ({
  textShadowColor: 'rgba(0,0,0,.9)', textShadowOffset: { width: 0, height: y }, textShadowRadius: blur,
});
export const noOutline: ViewStyle = {};
