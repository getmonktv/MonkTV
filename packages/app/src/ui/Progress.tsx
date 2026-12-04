// A thin progress line, 0..1: a programme on air, where a film stopped. `onArt` sits on an image (a darker track).
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { scrim, usePalette, useUi, veil } from './theme';

export const Progress = memo(function Progress({
  value,
  height,
  onArt,
}: {
  value: number;
  height?: number;
  onArt?: boolean;
}): ReactElement {
  const u = useUi();
  const p = usePalette();
  const h = height ?? (u.stacked ? 3 : Math.max(3, u.px(5)));
  return (
    <View
      style={{ height: h, borderRadius: h, backgroundColor: onArt ? scrim(0.7, p) : veil(0.2, p), overflow: 'hidden' }}
    >
      <View
        style={{
          height: h,
          width: `${Math.round(Math.max(0, Math.min(1, value)) * 1000) / 10}%`,
          borderRadius: h,
          backgroundColor: p.accent,
        }}
      />
    </View>
  );
});
