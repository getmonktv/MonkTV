// The focused title over the Library's rows and lists on wide screens: its logo (else its name), year and genres, its
// synopsis (its art is the page's HeroArt). From its saved snapshot only: no request, never a video.
import type { ReactElement } from 'react';
import { View } from 'react-native';
import type { Title } from '@monktv/catalog';
import { useLang } from '../../i18n';
import { genreName } from '../../i18n/genres';
import { Logo, Text, useUi, type Ui } from '../../ui';

/** Its height, over the rows. */
export const spotHeight = (u: Ui): number => u.px(330);
/** How far down its art goes. */
export const spotArt = (u: Ui): number => spotHeight(u) + u.px(200);

export function Spotlight({ title, width }: { title: Title; width: number }): ReactElement {
  const u = useUi();
  const lang = useLang();
  const facts = [
    title.year ? String(title.year) : '',
    ...(title.genres ?? []).slice(0, 2).map((g) => genreName(g, lang)),
  ]
    .filter((x) => !!x)
    .join(' · ');
  return (
    <View
      style={{
        height: spotHeight(u),
        paddingHorizontal: u.gutter,
        paddingBottom: u.px(24),
        justifyContent: 'flex-end',
      }}
      testID="library-spotlight"
    >
      <View style={{ width: Math.min(u.px(900), width * 0.5) }}>
        <Logo uri={title.logo} width={u.px(700)} height={u.px(130)} logoWidth={u.px(480)}>
          <Text variant="title" numberOfLines={2}>
            {title.name}
          </Text>
        </Logo>
        {facts ? (
          <Text variant="body" tone="ash" numberOfLines={1} style={{ marginTop: u.px(12) }}>
            {facts}
          </Text>
        ) : null}
        <Text variant="body" numberOfLines={2} style={{ marginTop: u.px(8), minHeight: u.px(64) }}>
          {title.overview ?? ''}
        </Text>
      </View>
    </View>
  );
}
