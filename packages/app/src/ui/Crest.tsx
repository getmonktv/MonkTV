// A team's crest, a player's flag: small, on the page itself, with no plate. ESPN's images are 500 px; its own resizer
// gives one about the size drawn (4 KB, not 43). On a dark ground a crest made for it, where there is one (Juventus' is
// black on the other).
import { memo, useContext, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { platform } from '../platform';
import { Img } from './Image';
import { Inverted, color } from './theme';

const HOST = 'https://a.espncdn.com';
const sized = (url: string, size: number): string => {
  const w = size > 40 ? 160 : 80;
  return url.startsWith(`${HOST}/i/`) ? `${HOST}/combiner/i?img=${url.slice(HOST.length)}&w=${w}&h=${w}` : url;
};

export const Crest = memo(function Crest({
  uri,
  size,
  dark: asked,
}: {
  uri: string | undefined;
  size: number;
  /** The ground it lies on, when it is not the page's (a card's plate). */
  dark?: boolean;
}): ReactElement {
  const inverted = useContext(Inverted);
  const dark = asked ?? color.dark !== inverted;
  const night = dark && uri && !/\/countries\//.test(uri) ? sized(uri.replace('/500/', '/500-dark/'), size) : undefined;
  const [failed, setFailed] = useState<string>();
  const use = night && night !== failed && !platform.imageFailed(night) ? night : uri && sized(uri, size);
  return (
    <View style={{ width: size, height: size }}>
      <Img uri={use} width={size} height={size} fit="contain" crossfade onError={() => setFailed(use)} />
    </View>
  );
});
