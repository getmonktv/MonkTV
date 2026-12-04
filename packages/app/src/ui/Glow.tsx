// The page's light: soft radial glows of the accent and of the theme's neutral behind every page (none in the player).
// Three static gradients under the content: drawn once, never moved by a scroll, no blur.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { Gradient } from '../platform';
import { color } from './theme';

// Clipped here: glows that reach past the page would widen it, and a focus scrolled into view would scroll it sideways.
const FILL = {
  position: 'absolute' as const,
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  overflow: 'hidden' as const,
  pointerEvents: 'none' as const,
};

export const PageGlow = memo(function PageGlow(): ReactElement | null {
  const k = color.glowK;
  if (!k) return null;
  return (
    <View style={FILL}>
      <Gradient
        direction="radial"
        colors={[`rgba(${color.accentRgb},${0.11 * k})`, `rgba(${color.accentRgb},0)`]}
        style={{ position: 'absolute', left: '-18%', top: '-40%', width: '70%', height: '90%' }}
      />
      <Gradient
        direction="radial"
        colors={[`rgba(${color.glowRgb},${0.24 * k})`, `rgba(${color.glowRgb},0)`]}
        style={{ position: 'absolute', right: '-20%', top: '-35%', width: '75%', height: '85%' }}
      />
      <Gradient
        direction="radial"
        colors={[`rgba(${color.glowRgb},${0.12 * k})`, `rgba(${color.glowRgb},0)`]}
        style={{ position: 'absolute', left: '15%', bottom: '-45%', width: '80%', height: '80%' }}
      />
    </View>
  );
});
