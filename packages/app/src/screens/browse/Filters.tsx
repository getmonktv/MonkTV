// Discover's filters, shared by Search and the Movies / Series page: one row
// of chips (Search's Type: Movies, Series, Anime and, where a source has live channels, Channels, which leaves the
// switch alone; then Clear filters × once one is set, Genre, Sort, Rating, Year, Age rating, Language, Hide watched). A
// set chip is filled and shows its value instead of its name. A chip with a chevron opens its choices in a centred
// dialog (a sheet on phones) that stays open: every choice applies at once. Wide screens wrap the chips (centred, or
// after a page's name); phones scroll them sideways, those set first, right after Clear (there its × alone).
import { useRef, type ReactElement } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { languageName } from '@monktv/player/types';
import { useLang, useStrings } from '../../i18n';
import { genreName } from '../../i18n/genres';
import { useCatalog } from '../../state';
import { Button, FocusGroup, MenuOverlay, setFocus, useUi, FilterChip, Segmented, Section } from '../../ui';
import { useGenres } from './data';
import {
  CERTS,
  GENRES,
  KINDS,
  LANGUAGES,
  NO_FILTERS,
  OLDEST,
  RATINGS,
  SORTS,
  VOTES,
  decadeYears,
  decades,
  filtersSet,
  withMax,
  withMin,
  yearsOf,
  type Filters,
  type Kind,
} from './model';
import { strings } from './strings';

export type FilterId = 'genre' | 'sort' | 'rating' | 'year' | 'cert' | 'lang';
type Strings = (typeof strings)['en'];

interface FilterChipsProps {
  /** Focus keys and test ids: `<prefix>-f-<chip>`, `<prefix>-type-<kind>`, the choices `<prefix>-<filter>-<value>`. */
  prefix: string;
  kind: Kind;
  /** Search's Type switch (Movies, Series, Anime). The Movies / Series page keeps its section's kind. */
  onKind?(k: Kind): void;
  /** Search: Channels at the switch's end (a source has live channels). Picked (`on`), the switch is the row: no
   *  filter applies to channels. */
  channels?: { on: boolean; onPick(): void };
  filters: Filters;
  onChange(f: Filters): void;
  /** Opens a filter's dialog (`FilterDialog`), which the screen keeps: the chips move between the rows and the grid,
   *  and the dialog stays open meanwhile. */
  onOpen(id: FilterId): void;
  /** Wide screens: the chips from the start of their line (after a page's name), not centred. */
  start?: boolean;
}

const without = (f: Filters, ...keys: (keyof Filters)[]): Filters => {
  const out = { ...f };
  for (const k of keys) delete out[k];
  return out;
};

/** "2010s", "90s", or the years before the decades offered. */
function decadeName(t: Strings, d: number, year: number): string {
  if (d === OLDEST) return `${OLDEST}–${decadeYears(d, year).to}`;
  return t.decade.replace('{n}', d >= 2000 ? String(d) : String(d % 100).padStart(2, '0'));
}

/** A chip row's remote moves (a FocusGroup's `next`): Left and Right by order, even where the row wraps; Up and Down
 *  leave it. */
export const rowNext =
  (keys: readonly string[]) =>
  (dir: string, from: string): string | undefined => {
    const i = keys.indexOf(from);
    return dir === 'left' ? keys[i - 1] : dir === 'right' && i >= 0 ? keys[i + 1] : undefined;
  };

/** The kind's genres with their names, and the age ratings of the catalog's country (films only). */
function useChoices(kind: Kind): { genres: { id: number; name: string }[]; certs: readonly string[] } {
  const catalog = useCatalog();
  // Anime's genres are numbered as the films': their names too.
  const names = useGenres(catalog, kind === 'series' ? 'series' : 'movie')?.names ?? [];
  const lang = useLang();
  const genres = GENRES[kind]
    .map((id) => names.find((g) => g.id === id))
    .filter((g): g is { id: number; name: string } => !!g)
    .map((g) => ({ id: g.id, name: genreName(g.name, lang) }));
  return { genres, certs: kind === 'movie' && catalog.region ? (CERTS[catalog.region] ?? []) : [] };
}

const isOn = (chip: ReactElement): boolean | undefined => (chip.props as { on?: boolean }).on;

export function FilterChips(p: FilterChipsProps): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const lang = useLang();
  const { kind, filters: f, onChange, prefix } = p;
  const { genres, certs } = useChoices(kind);
  const year = new Date().getFullYear();
  const gap = u.size(8, 10);
  const strip = useRef<ScrollViewInstance>(null);

  // A chip opens its filter's dialog (a chevron), unless it does `press` itself.
  const chip = (
    id: string,
    label: string,
    value: string | undefined,
    on: boolean,
    press?: () => void,
    said = value,
  ): ReactElement => (
    <FilterChip
      key={id}
      id={`${prefix}-f-${id}`}
      label={on && value ? value : label}
      a11y={on && said ? `${label}: ${said}` : label}
      on={on}
      chevron={!press}
      onPress={press ?? (() => p.onOpen(id as FilterId))}
    />
  );

  const rating = f.min || f.max || f.votes;
  // Only what is set: "7+", "6–8", "Up to 6", "7+ · 100+ votes".
  const score =
    f.min && f.max
      ? f.min === f.max
        ? String(f.min)
        : t.range.replace('{from}', String(f.min)).replace('{to}', String(f.max))
      : f.min
        ? t.atLeast.replace('{n}', String(f.min))
        : f.max && `${t.to} ${f.max}`;
  const ratingValue = [score, f.votes && t.votesOver.replace('{n}', String(f.votes))].filter(Boolean).join(' · ');
  const set = filtersSet(f);
  const picked = f.genres.map((id) => genres.find((g) => g.id === id)?.name).filter(Boolean);
  const chips: ReactElement[] = [
    chip(
      'genre',
      t.genre,
      picked.length > 1 ? `${picked[0]} +${picked.length - 1}` : picked[0],
      f.genres.length > 0,
      undefined,
      picked.join(', '),
    ),
    chip('sort', t.sort, f.sort && t.sorts[f.sort], !!f.sort),
    chip('rating', t.rating, ratingValue, !!rating),
    chip(
      'year',
      t.year,
      f.year ? String(f.year) : f.decade ? decadeName(t, f.decade, year) : undefined,
      !!(f.year || f.decade),
    ),
    // Films only, where the catalog's country rates them.
    ...(certs.length ? [chip('cert', t.age, f.cert, !!f.cert)] : []),
    chip('lang', t.languageChip, f.lang ? (languageName(f.lang, lang) ?? f.lang) : undefined, !!f.lang),
    chip('hide', t.hideWatched, undefined, !!f.hide, () =>
      onChange(f.hide ? without(f, 'hide') : { ...f, hide: true }),
    ),
  ];
  // What is set shows without a swipe.
  if (u.stacked) chips.sort((a, b) => Number(!!isOn(b)) - Number(!!isOn(a)));
  // Clear first: the one way back to no filter (Browse's rows).
  if (set)
    chips.unshift(
      <FilterChip
        key="clear"
        id={`${prefix}-f-clear`}
        {...(u.stacked ? { icon: 'close' as const, a11y: t.clear } : { label: t.clear, close: true })}
        onPress={() => {
          // The chip goes with what it cleared: the focus moves to the next one.
          if (!u.stacked) void setFocus(`${prefix}-f-genre`);
          onChange(NO_FILTERS);
        }}
      />,
    );

  // Search's Type: a segmented switch in the row (Left / Right and OK on a remote, a tap on touch).
  const ch = p.channels;
  const type = p.onKind ? (
    <Segmented<Kind | 'channels'>
      key="type"
      hug
      focusKey={`${prefix}-type`}
      options={(ch ? [...KINDS, 'channels' as const] : KINDS).map((k) => ({
        id: k,
        label: t.kinds[k],
        testID: `${prefix}-type-${k}`,
      }))}
      value={ch?.on ? 'channels' : kind}
      onChange={(k) => (k === 'channels' ? ch?.onPick() : p.onKind?.(k))}
      style={{ marginRight: gap, marginBottom: u.stacked ? 0 : gap }}
    />
  ) : null;
  // Channels picked: only the switch.
  const row = ch?.on ? [] : chips;

  if (u.stacked)
    return (
      <View testID={`${prefix}-filters`}>
        <ScrollView
          ref={strip}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: u.gutter, paddingVertical: 4 }}
        >
          {type}
          {type && set && row.length ? (
            // After Search's switch, which fills a phone's row, what is set comes into view.
            <View
              onLayout={(e) =>
                strip.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - u.gutter), animated: false })
              }
            />
          ) : null}
          {row}
        </ScrollView>
      </View>
    );
  return (
    <FocusGroup
      focusKey={`${prefix}-filters`}
      testID={`${prefix}-filters`}
      next={rowNext((p.onKind ? [`${prefix}-type`] : []).concat(row.map((c) => `${prefix}-f-${String(c.key)}`)))}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: p.start ? 'flex-start' : 'center',
        paddingHorizontal: p.start ? 0 : u.gutter,
      }}
    >
      {type}
      {row}
    </FocusGroup>
  );
}

/** One filter's choices; each applies at once and the dialog stays open (Back closes it, on its chip). */
export function FilterDialog({
  id,
  prefix,
  kind,
  filters: f,
  onChange,
  onClose,
}: {
  id: FilterId;
  prefix: string;
  kind: Kind;
  filters: Filters;
  onChange(f: Filters): void;
  onClose(): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const lang = useLang();
  const { genres, certs } = useChoices(kind);
  const year = new Date().getFullYear();
  let first: string | undefined;
  const choice = (key: string, label: string, selected: boolean, next: Filters): ReactElement => {
    const fk = `${prefix}-${id}-${key}`;
    if (selected && !first) first = fk;
    return (
      <View key={key} style={{ marginRight: u.size(8, 16), marginBottom: u.size(8, 16) }}>
        <Button label={label} selected={selected} focusKey={fk} testID={fk} onPress={() => onChange(next)} />
      </View>
    );
  };
  let wraps = 0;
  const wrap = (items: ReactElement[]): ReactElement => (
    <View key={`w${wraps++}`} style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {items}
    </View>
  );
  let title = '';
  let body: ReactElement[] = [];
  if (id === 'genre') {
    title = t.genre;
    body = [
      wrap(
        genres.map((g) => {
          const on = f.genres.indexOf(g.id) >= 0;
          return choice(String(g.id), g.name, on, {
            ...f,
            genres: on ? f.genres.filter((x) => x !== g.id) : f.genres.concat(g.id),
          });
        }),
      ),
    ];
    if (f.genres.length > 1)
      body.push(
        wrap([choice('all', t.all, !f.any, without(f, 'any')), choice('some', t.some, !!f.any, { ...f, any: true })]),
      );
  } else if (id === 'sort') {
    title = t.sort;
    body = [wrap(SORTS.map((s) => choice(s, t.sorts[s], f.sort === s, { ...f, sort: s })))];
  } else if (id === 'rating') {
    title = t.rating;
    const scores = (end: 'min' | 'max'): ReactElement =>
      wrap(
        [choice(`${end}-any`, t.any, !f[end], without(f, end))].concat(
          RATINGS.map((n) =>
            choice(`${end}-${n}`, String(n), f[end] === n, end === 'min' ? withMin(f, n) : withMax(f, n)),
          ),
        ),
      );
    body = [
      <Section key="a" label={t.from} />,
      scores('min'),
      <Section key="b" label={t.to} />,
      scores('max'),
      <Section key="c" label={t.votes} />,
      wrap(
        [choice('votes-any', t.any, !f.votes, without(f, 'votes'))].concat(
          VOTES.map((n) =>
            choice(`votes-${n}`, t.atLeast.replace('{n}', String(n)), f.votes === n, { ...f, votes: n }),
          ),
        ),
      ),
    ];
  } else if (id === 'year') {
    title = t.year;
    body = [
      <Section key="a" label={t.decadeLabel} />,
      wrap(
        [choice('any', t.any, !f.decade, without(f, 'decade', 'year'))].concat(
          decades(year).map((d) =>
            choice(String(d), decadeName(t, d, year), f.decade === d, { ...without(f, 'year'), decade: d }),
          ),
        ),
      ),
    ];
    if (f.decade)
      body.push(
        <Section key="b" label={t.exactYear} />,
        wrap(
          [choice('exact-any', t.any, !f.year, without(f, 'year'))].concat(
            yearsOf(f.decade, year).map((y) => choice(`y${y}`, String(y), f.year === y, { ...f, year: y })),
          ),
        ),
      );
  } else if (id === 'cert') {
    title = t.age;
    body = [
      wrap(
        [choice('any', t.any, !f.cert, without(f, 'cert'))].concat(
          certs.map((c) => choice(c, c, f.cert === c, { ...f, cert: c })),
        ),
      ),
    ];
  } else {
    title = t.language;
    body = [
      wrap(
        [choice('any', t.any, !f.lang, without(f, 'lang'))].concat(
          LANGUAGES.map((l) => choice(l, languageName(l, lang) ?? l, f.lang === l, { ...f, lang: l })),
        ),
      ),
    ];
  }
  return (
    <MenuOverlay
      title={title}
      focusKey={`${prefix}-dialog`}
      initialFocus={first}
      onClose={onClose}
      testID={`${prefix}-dialog`}
    >
      {body}
    </MenuOverlay>
  );
}
