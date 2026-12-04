// What a title is, in one line of separate items with space between them (no separators): rating, year, runtime or
// seasons, the certification as a chip, then genres in ash. The billboard and the title page show the same facts.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Title, TitleDetail } from '@monktv/catalog';
import { formatNumber, formatRuntime, plural, useLang, type Dict } from '../i18n';
import { genreName } from '../i18n/genres';
import { Chip } from './Chip';
import { Text } from './Text';
import { useUi } from './theme';

const SEASONS: Dict<{ one: string; other: string }> = {
  en: { one: '{n} season', other: '{n} seasons' },
  it: { one: '{n} stagione', other: '{n} stagioni' },
};

export const Facts = memo(function Facts({
  title,
  detail,
  imdb,
  center,
  genres = 3,
  testID,
}: {
  title: Title;
  detail: TitleDetail | undefined;
  /** IMDb's score: its badge, in place of the catalog's star rating. */
  imdb?: number | undefined;
  center?: boolean;
  genres?: number;
  testID?: string;
}): ReactElement {
  const u = useUi();
  const lang = useLang();
  const parts: string[] = [];
  if (title.year) parts.push(String(title.year));
  if (detail?.runtime && title.type === 'movie') parts.push(formatRuntime(detail.runtime));
  const seasons = (detail?.seasons ?? []).filter((s) => s.number > 0 && s.episodeCount > 0).length;
  if (seasons) parts.push(plural(seasons, lang, SEASONS[lang]));
  const kinds = (detail?.genres ?? title.genres ?? []).slice(0, genres).map((g) => genreName(g, lang));
  const item = { marginRight: u.stacked ? 12 : u.px(24), marginBottom: u.stacked ? 4 : u.px(6) };
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        justifyContent: center ? 'center' : 'flex-start',
        marginBottom: u.stacked ? 12 : u.px(18),
      }}
      testID={testID}
    >
      {imdb ? (
        <View style={[item, { flexDirection: 'row', alignItems: 'center' }]} testID="facts-imdb">
          <View
            style={{
              backgroundColor: '#F5C518',
              borderRadius: u.stacked ? 3 : u.px(5),
              paddingHorizontal: u.stacked ? 4 : u.px(7),
              marginRight: u.stacked ? 5 : u.px(8),
            }}
          >
            <Text variant="caption" style={{ color: '#000000', fontWeight: '800' }}>
              IMDb
            </Text>
          </View>
          <Text variant="caption" style={{ fontWeight: '700' }}>
            {formatNumber(imdb, lang, 1)}
          </Text>
        </View>
      ) : title.rating ? (
        <Text
          variant="caption"
          style={[item, { fontWeight: '700' }]}
        >{`★ ${formatNumber(title.rating, lang, 1)}`}</Text>
      ) : null}
      {parts.map((p) => (
        <Text key={p} variant="caption" style={item}>
          {p}
        </Text>
      ))}
      {detail?.certification ? <Chip label={detail.certification} tone="outline" style={item} /> : null}
      {kinds.map((g) => (
        <Text key={g} variant="caption" tone="ash" style={item}>
          {g}
        </Text>
      ))}
    </View>
  );
});
