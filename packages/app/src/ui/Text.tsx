// Text in the app's one family and scale.
import type { ReactElement } from 'react';
import { Text as RNText, type TextProps } from 'react-native';
import { usePalette, useUi, type TypeName } from './theme';

export type Tone = 'bone' | 'ash' | 'ember' | 'ink' | 'accent';

export interface AppTextProps extends TextProps {
  variant?: TypeName;
  tone?: Tone;
}

export function Text({ variant = 'body', tone = 'bone', style, ...rest }: AppTextProps): ReactElement {
  const u = useUi();
  const p = usePalette();
  return <RNText {...rest} style={[u.type[variant], { color: p[tone] }, style]} />;
}
