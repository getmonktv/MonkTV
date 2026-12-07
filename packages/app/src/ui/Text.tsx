// Text in Allo, in the app's scale (docs/design.md › Type). Tones are the text roles only: text (`bone`), text2
// (`ash`), the page colour on a solid fill (`ink`) and labels on the accent (`onAccent`). No coloured text.
import type { ReactElement } from 'react';
import { Text as RNText, type TextProps } from 'react-native';
import { usePalette, useUi, type TypeName } from './theme';

export type Tone = 'bone' | 'ash' | 'ink' | 'onAccent';

export interface AppTextProps extends TextProps {
  variant?: TypeName;
  tone?: Tone;
}

export function Text({ variant = 'body', tone = 'bone', style, ...rest }: AppTextProps): ReactElement {
  const u = useUi();
  const p = usePalette();
  return <RNText {...rest} style={[u.type[variant], { color: p[tone] }, style]} />;
}
