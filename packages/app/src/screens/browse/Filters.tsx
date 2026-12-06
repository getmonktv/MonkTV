// Discover's filters (as ARVIO's DiscoverFilterRow and panels), shared by Search and the Movies / Series grid: one row
// of chips (Type, Genre, Sort, Rating, Year, Age rating, Language, Hide watched, then Clear filters once one is set). A
// set chip is filled and shows its value instead of its name. A chip with a chevron opens its choices in a centred
// dialog (a sheet on phones) that stays open: every choice applies at once. Wide screens wrap the chips, centred;
// phones scroll them sideways.
import { useState, type ReactElement } from 'react';
import { ScrollView, View } from 'react-native';
import { useStrings } from '../../i18n';
import { useCatalog } from '../../state';
import {
  Button,
  Dialog,
  FocusGroup,
  Focusable,
  Icon,
  Sheet,
  Text,
  color,
  setFocus,
  useUi,
  veil,
  type IconName,
  type Ui,
} from '../../ui';
import { Section } from '../settings/controls';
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

export interface FilterChipsProps {
  /** Focus keys and test ids: `<prefix>-f-<chip>`, `<prefix>-type-<kind>`, the choices `<prefix>-<filter>-<value>`. */
  prefix: string;
  kind: Kind;
  /** Search's Type switch (Movies, Series, Anime). The Movies / Series grid keeps its section's kind. */
  onKind?(k: Kind): void;
  filters: Filters;
  onChange(f: Filters): void;
  /** Opens a filter's dialog where the screen keeps it (Search: the chips move between the rows and the grid on a
   *  phone, and the dialog must stay open meanwhile). Without it the row keeps its own. */
  onOpen?(id: FilterId): void;
}

const without = (f: Filters, ...keys: (keyof Filters)[]): Filters => {
  const out = { ...f };
  for (const k of keys) delete out[k];
  return out;
};

/** "2010s", "90s", or the years before the decades offered. */
export function decadeName(t: Strings, d: number, year: number): string {
  if (d === OLDEST) return `${OLDEST}–${decadeYears(d, year).to}`;
  return t.decade.replace('{n}', d >= 2000 ? String(d) : String(d % 100).padStart(2, '0'));
}

export const pillHeight = (u: Ui): number => (u.stacked ? u.button : u.px(56));

/** A chip row's remote moves (a FocusGroup's `next`): Left and Right by order, even where the row wraps; Up and Down
 *  leave it. */
export const rowNext =
  (keys: readonly string[]) =>
  (dir: string, from: string): string | undefined => {
    const i = keys.indexOf(from);
    return dir === 'left' ? keys[i - 1] : dir === 'right' && i >= 0 ? keys[i + 1] : undefined;
  };

/** A chip of a chip row (filters, recent searches): filled with the value when set (as ARVIO), a chevron when it opens
 *  choices, faded when it does nothing here. */
export function Pill(p: {
  id: string;
  icon?: IconName;
  label: string;
  a11y?: string;
  on?: boolean;
  chevron?: boolean;
  /** A × after the label: pressing it takes the chip away (Search's scope). */
  close?: boolean;
  dim?: boolean;
  onPress(): void;
}): ReactElement {
  const u = useUi();
  const on = !!p.on;
  return (
    <Focusable
      focusKey={p.id}
      testID={p.id}
      label={p.a11y ?? p.label}
      selected={on}
      onPress={p.onPress}
      ringRadius={u.radius.control}
      style={{
        height: pillHeight(u),
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: u.stacked ? 12 : u.px(14),
        marginRight: u.stacked ? 8 : u.px(10),
        marginBottom: u.stacked ? 0 : u.px(10),
        borderRadius: u.radius.control,
        borderWidth: 1,
        borderColor: on ? color.bone : color.hairline,
        backgroundColor: on ? color.bone : veil(0.06),
        opacity: p.dim ? 0.45 : 1,
      }}
    >
      {p.icon ? (
        <View style={{ marginRight: u.stacked ? 6 : u.px(8) }}>
          <Icon name={p.icon} size={u.stacked ? 16 : u.px(22)} color={on ? color.ink : color.ash} />
        </View>
      ) : null}
      <Text
        variant="caption"
        numberOfLines={1}
        style={{ maxWidth: u.stacked ? 180 : u.px(320), fontWeight: '600', color: on ? color.ink : color.bone }}
      >
        {p.label}
      </Text>
      {p.chevron || p.close ? (
        <View style={{ marginLeft: u.stacked ? 4 : u.px(6) }}>
          <Icon
            name={p.close ? 'close' : 'chevron-down'}
            size={u.stacked ? 14 : u.px(20)}
            color={on ? color.ink : color.ash}
          />
        </View>
      ) : null}
    </Focusable>
  );
}

/** The kind's genres with their names, and the age ratings of the catalog's country (films only). */
function useChoices(kind: Kind): { genres: { id: number; name: string }[]; certs: readonly string[] } {
  const catalog = useCatalog();
  // Anime's genres are numbered as the films' (as ARVIO): their names too.
  const names = useGenres(catalog, kind === 'series' ? 'series' : 'movie')?.names ?? [];
  const genres = GENRES[kind]
    .map((id) => names.find((g) => g.id === id))
    .filter((g): g is { id: number; name: string } => !!g);
  return { genres, certs: kind === 'movie' && catalog.region ? (CERTS[catalog.region] ?? []) : [] };
}

export function FilterChips(p: FilterChipsProps): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const { kind, filters: f, onChange, prefix } = p;
  const { genres, certs } = useChoices(kind);
  const year = new Date().getFullYear();
  const [own, setOwn] = useState<FilterId | undefined>();
  const open = p.onOpen ? undefined : own;
  const setOpen = p.onOpen ?? setOwn;
  const h = pillHeight(u);
  const gap = u.stacked ? 8 : u.px(10);
  const any = t.any;

  const chip = (
    id: string,
    icon: IconName,
    label: string,
    value: string | undefined,
    on: boolean,
    onPress: () => void,
    o: { chevron?: boolean; dim?: boolean } = {},
  ): ReactElement => (
    <Pill
      key={id}
      id={`${prefix}-f-${id}`}
      icon={icon}
      label={on && value ? value : label}
      a11y={on && value ? `${label}: ${value}` : label}
      on={on}
      onPress={onPress}
      {...o}
    />
  );

  const rating = f.min || f.max || f.votes;
  const ratingValue = `${t.range.replace('{from}', f.min ? String(f.min) : any).replace('{to}', f.max ? String(f.max) : any)}${f.votes ? ` · ${t.atLeast.replace('{n}', String(f.votes))}` : ''}`;
  const set = filtersSet(f);
  const chips: ReactElement[] = [
    chip(
      'genre',
      'movies',
      t.genre,
      f.genres
        .map((id) => genres.find((g) => g.id === id)?.name ?? '')
        .filter((x) => !!x)
        .join(', '),
      f.genres.length > 0,
      () => setOpen('genre'),
      { chevron: true },
    ),
    chip('sort', 'list', t.sort, t.sorts[f.sort], f.sort !== 'popular', () => setOpen('sort'), { chevron: true }),
    chip('rating', 'star', t.rating, ratingValue, !!rating, () => setOpen('rating'), { chevron: true }),
    chip(
      'year',
      'guide',
      t.year,
      f.year ? String(f.year) : f.decade ? decadeName(t, f.decade, year) : undefined,
      !!(f.year || f.decade),
      () => setOpen('year'),
      { chevron: true },
    ),
    chip(
      'cert',
      'lock',
      t.age,
      f.cert,
      !!f.cert && certs.length > 0,
      () => (certs.length ? setOpen('cert') : undefined),
      {
        chevron: true,
        dim: !certs.length,
      },
    ),
    chip(
      'lang',
      'language',
      t.language,
      f.lang ? (t.languages[f.lang] ?? f.lang) : undefined,
      !!f.lang,
      () => setOpen('lang'),
      { chevron: true },
    ),
    chip('hide', 'eye-off', t.hideWatched, undefined, !!f.hide, () =>
      onChange(f.hide ? without(f, 'hide') : { ...f, hide: true }),
    ),
  ];
  if (set)
    chips.push(
      chip('clear', 'restart', t.clear, undefined, false, () => {
        // The chip goes with what it cleared: the focus steps one chip left.
        if (!u.stacked) void setFocus(`${prefix}-f-hide`);
        onChange(NO_FILTERS);
      }),
    );

  // Search's Type: a segmented switch in the row (Left / Right and OK on a remote, a tap on touch).
  const type = p.onKind ? (
    <FocusGroup
      key="type"
      focusKey={`${prefix}-type`}
      preferred={`${prefix}-type-${kind}`}
      style={{
        flexDirection: 'row',
        height: h,
        marginRight: gap,
        marginBottom: u.stacked ? 0 : gap,
        padding: u.stacked ? 3 : u.px(4),
        borderRadius: u.radius.control,
        borderWidth: 1,
        borderColor: color.hairline,
        backgroundColor: veil(0.04),
      }}
    >
      {KINDS.map((k) => {
        const on = k === kind;
        return (
          <Focusable
            key={k}
            focusKey={`${prefix}-type-${k}`}
            testID={`${prefix}-type-${k}`}
            role="tab"
            checked={on}
            label={t.kinds[k]}
            lift={false}
            ringRadius={u.radius.control}
            onPress={() => {
              if (!on) p.onKind?.(k);
            }}
            style={{
              justifyContent: 'center',
              paddingHorizontal: u.stacked ? 12 : u.px(14),
              borderRadius: u.radius.control,
              backgroundColor: on ? veil(0.14) : 'transparent',
            }}
          >
            <Text
              variant="caption"
              numberOfLines={1}
              style={{ color: on ? color.bone : color.ash, fontWeight: on ? '700' : '600' }}
            >
              {t.kinds[k]}
            </Text>
          </Focusable>
        );
      })}
    </FocusGroup>
  ) : null;

  const dialog = open ? (
    <FilterDialog
      id={open}
      prefix={prefix}
      kind={kind}
      filters={f}
      onChange={onChange}
      onClose={() => setOwn(undefined)}
    />
  ) : null;

  if (u.stacked)
    return (
      <View testID={`${prefix}-filters`}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: u.gutter, paddingVertical: 4 }}
        >
          {type}
          {chips}
        </ScrollView>
        {dialog}
      </View>
    );
  return (
    <FocusGroup
      focusKey={`${prefix}-filters`}
      testID={`${prefix}-filters`}
      next={rowNext((p.onKind ? [`${prefix}-type`] : []).concat(chips.map((c) => `${prefix}-f-${String(c.key)}`)))}
      style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', paddingHorizontal: u.gutter }}
    >
      {type}
      {chips}
      {dialog}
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
  const { genres, certs } = useChoices(kind);
  const year = new Date().getFullYear();
  const Overlay = u.stacked ? Sheet : Dialog;
  let first: string | undefined;
  const choice = (key: string, label: string, selected: boolean, next: Filters): ReactElement => {
    const fk = `${prefix}-${id}-${key}`;
    if (selected && !first) first = fk;
    return (
      <View key={key} style={{ marginRight: u.stacked ? 8 : u.px(16), marginBottom: u.stacked ? 8 : u.px(16) }}>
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
  let hint = t.panelHint;
  let body: ReactElement[] = [];
  if (id === 'genre') {
    title = t.genre;
    hint = t.genreHint;
    body = [
      wrap([choice('all', t.all, !f.any, without(f, 'any')), choice('some', t.some, !!f.any, { ...f, any: true })]),
      <Section key="s" label={t.genre} />,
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
  } else if (id === 'sort') {
    title = t.sort;
    body = [wrap(SORTS.map((s) => choice(s, t.sorts[s], f.sort === s, { ...f, sort: s })))];
  } else if (id === 'rating') {
    title = t.rating;
    hint = t.ratingHint;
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
    hint = t.yearHint;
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
    hint = t.ageHint;
    body = [
      wrap(
        [choice('any', t.any, !f.cert, without(f, 'cert'))].concat(
          certs.map((c) => choice(c, c, f.cert === c, { ...f, cert: c })),
        ),
      ),
    ];
  } else {
    title = t.language;
    hint = t.languageHint;
    body = [
      wrap(
        [choice('any', t.any, !f.lang, without(f, 'lang'))].concat(
          LANGUAGES.map((l) => choice(l, t.languages[l] ?? l, f.lang === l, { ...f, lang: l })),
        ),
      ),
    ];
  }
  return (
    <Overlay
      title={title}
      focusKey={`${prefix}-dialog`}
      {...(first ? { initialFocus: first } : {})}
      onClose={onClose}
      testID={`${prefix}-dialog`}
    >
      {body}
      <Text variant="caption" tone="ash" style={{ marginTop: u.stacked ? 8 : u.px(12) }}>
        {hint}
      </Text>
    </Overlay>
  );
}
