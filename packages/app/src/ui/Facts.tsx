// What a title is, in one line of separate items with space between them (no separators): the IMDb badge, year (the
// day of a release still to come), runtime or seasons, the certification as a chip, then genres in ash. One line always: what does not fit is left out
// (genres first), so the line never grows. The rating is IMDb's only, and nothing in the line is replaced: it
// shows once the detail is there (or after a short wait), fading in, and the badge's place is kept until IMDb answers.
// The billboard and the title page show the same facts.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Title, TitleDetail } from '@monktv/catalog';
import { formatNumber, formatRuntime, plural, upcomingDate, useLang, type Dict } from '../i18n';
import { genreName } from '../i18n/genres';
import { Chip } from './Chip';
import { Icon } from './Icon';
import { MotionView, useSettled, useTo } from './motion';
import { Text } from './Text';
import { color, font, tabular, motion, useUi } from './theme';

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
  /** IMDb's score; null: none; undefined: not known yet (its place is kept). */
  imdb: number | null | undefined;
  center?: boolean;
  genres?: number;
  testID?: string;
}): ReactElement {
  const u = useUi();
  const lang = useLang();
  const parts: string[] = [];
  // Still to come: the day, as a card says it, in the year's place.
  const date = upcomingDate(title.released, lang);
  if (title.year && !date) parts.push(String(title.year));
  if (detail?.runtime && title.type === 'movie') parts.push(formatRuntime(detail.runtime));
  const seasons = (detail?.seasons ?? []).filter((s) => s.number > 0 && s.episodeCount > 0).length;
  if (seasons) parts.push(plural(seasons, lang, SEASONS[lang]));
  const kinds = (detail?.genres ?? title.genres ?? []).slice(0, genres).map((g) => genreName(g, lang));
  const item = { marginRight: u.size(12, 24) };
  // Centred, the place kept for the badge would show as a hole on the left: the line waits for the score too.
  const settled = useSettled(!!detail && (!center || imdb !== undefined));
  const shown = useTo({ opacity: settled ? 1 : 0 }, motion.fadeMs);
  const badge = useTo({ opacity: imdb ? 1 : 0 }, motion.fadeMs);
  return (
    <MotionView
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'wrap',
          justifyContent: center ? 'center' : 'flex-start',
          // One line: a wrapped item is clipped away whole.
          height: Math.max(u.chip, u.type.caption.lineHeight as number),
          overflow: 'hidden',
          marginBottom: u.size(12, 18),
          // The last item's own margin, which would pull a centred line to the left.
          marginRight: center ? -item.marginRight : 0,
        },
        shown as object,
      ]}
      testID={testID}
    >
      {imdb !== null ? (
        <MotionView
          style={[item, { flexDirection: 'row', alignItems: 'center' }, badge as object]}
          testID={imdb ? 'facts-imdb' : 'facts-imdb-wait'}
        >
          <View
            style={{
              backgroundColor: '#F5C518',
              borderRadius: u.size(3, 5),
              paddingHorizontal: u.size(4, 7),
              marginRight: u.size(5, 8),
            }}
          >
            <Text variant="caption" style={{ color: '#000000', ...font('700') }}>
              IMDb
            </Text>
          </View>
          {/* Digits of one width: the place kept for the score is the score's. */}
          <Text variant="caption" style={{ ...font('700'), ...tabular }}>
            {formatNumber(imdb ?? 0, lang, 1)}
          </Text>
        </MotionView>
      ) : null}
      {date ? (
        <View style={[item, { flexDirection: 'row', alignItems: 'center' }]} testID="facts-upcoming">
          <Icon name="calendar" size={u.size(14, 24)} color={color.ash} />
          <Text variant="caption" style={{ marginLeft: u.size(5, 8) }}>
            {date}
          </Text>
        </View>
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
    </MotionView>
  );
});
