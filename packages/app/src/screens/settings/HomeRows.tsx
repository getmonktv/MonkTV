// Settings › Home: Home's rows in the user's order (built-in ones can be moved, the user's own can also be edited and
// removed), and the page that makes a row: TMDB filters, or a pasted link whose kind comes from the link itself (a TMDB
// page or an MDBList list, read with the app's own TMDB key: never a key of the user's), checked by a preview that must
// show a title before the row is saved. Previews and choices are catalog (metadata) requests, never a stream.
import { strings as sportsStrings } from '../sports/strings';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import {
  CatalogError,
  listLink,
  parseListLink,
  type Catalog,
  type MediaType,
  type Option,
  type RowDef,
  type Title,
} from '@monktv/catalog';
import { useLang } from '../../i18n';
import { rowTitle } from '../../i18n/rows';
import { nav } from '../../nav';
import { MAX_CUSTOM, moveName, settings, useCatalog, useSettings, type CustomRow, type HomePrefs } from '../../state';
import {
  font,
  Button,
  Group,
  Line,
  Poster,
  Pulse,
  ReorderList,
  carried,
  Segmented,
  Sheet,
  Skel,
  Text,
  TextField,
  setFocus,
  toast,
  useUi,
  ChoiceLine,
  Confirm,
  PhoneInput,
  Section,
  type ChoiceOption,
} from '../../ui';
import { useInitialFocus } from '../../shell/screen';
import { genreName } from '../../i18n/genres';
import { strings as homeStrings } from '../home/strings';
import { SERVICES_ROW, builtInRows, homeOrder, orderWith } from '../home/model';
import { defaultRowName, yearChoices, yearsLabel, type Years } from './model';
import { AsideSwitch, FormPage, after } from './controls';
import { useAddonRows } from '../home/addons';
import { useHintToast } from '../../shell/hints';
import { ORDER_HINT, type Go } from './Sources';
import type { RowLang, SettingsStrings } from './strings';

interface HomeRow {
  id: string;
  name: string;
  custom: boolean;
  hidden: boolean;
}

/** Every Home row (built-in, the add-ons' lists, the user's own), in the user's order: its id, its name, whether it is
 *  one of the user's own and whether it is hidden. */
export function useHomeRows(): HomeRow[] {
  const lang = useLang();
  const catalog = useCatalog();
  const home = useSettings((s) => s.home);
  const addons = useAddonRows();
  return useMemo(() => {
    const h = homeStrings[lang];
    const rows = catalog.rows();
    const names = new Map<string, string>([
      ['continue', h.continueWatching],
      ['list', h.myList],
      ['favs', h.favouriteChannels],
      ['sports', sportsStrings[lang].title],
      [SERVICES_ROW, h.services],
    ]);
    for (const r of rows.concat(addons)) names.set(r.id, rowTitle(r, lang));
    const hidden = home.hidden ?? [];
    return homeOrder(builtInRows(catalog).concat(addons.map((r) => r.id)), home.custom ?? [], home.order).map((e) => ({
      id: e.id,
      name: e.custom ? e.custom.name : names.get(e.id)!,
      custom: !!e.custom,
      hidden: hidden.indexOf(e.id) >= 0,
    }));
  }, [lang, catalog, home, addons]);
}

/** A row's name, and "Yours" or "Hidden". */
function RowName({ row, t }: { row: HomeRow; t: SettingsStrings }): ReactElement {
  const u = useUi();
  const note = row.custom ? t.yours : '';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Text
        variant="body"
        tone={row.hidden ? 'ash' : 'bone'}
        numberOfLines={1}
        style={{ ...font('600'), flex: 1, minWidth: 0 }}
      >
        {row.name}
      </Text>
      {note ? (
        <Text variant="body" tone="ash" numberOfLines={1} style={{ marginLeft: u.size(8, 16) }}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

const saveHome = (patch: Partial<HomePrefs>): void => {
  const home = { ...settings.getState().home, ...patch };
  if (!home.order) delete home.order;
  if (!home.hidden) delete home.hidden;
  settings.update({ home });
};

/** The Home category: what rows can do, "Add row", then every row (one of the user's own says so); a row opens its
 *  sheet. */
export function HomeRowsBody({ t, go }: { t: SettingsStrings; go: Go }): ReactElement {
  const u = useUi();
  const catalog = useCatalog();
  const rows = useHomeRows();
  const ordered = useSettings((s) => !!s.home.order);
  const [open, setOpen] = useState<number | undefined>();
  const [reset, setReset] = useState(false);
  const [removing, setRemoving] = useState<HomeRow | undefined>();
  const own = rows.filter((r) => r.custom).length;
  // Without a TMDB key its line leads to it (About).
  const keyed = catalog.supports('discover');
  const full = keyed && own >= MAX_CUSTOM;
  const row = open === undefined ? undefined : rows[open];
  const words = useMemo(() => ({ up: t.moveUp, down: t.moveDown }), [t]);
  useHintToast(ORDER_HINT, u.tv ? t.holdHintTv : t.holdHint, rows.length > 1);

  // The sheet closes, and the focus follows the row to its new place.
  const move = (r: HomeRow, to: 'top'): void => {
    setOpen(undefined);
    const order = moveName(
      rows.map((x) => x.id),
      r.id,
      to,
    );
    saveHome({ order });
    after(() => void setFocus(`home-row-${order.indexOf(r.id)}`));
  };
  const toggle = (r: HomeRow): void => {
    const was = settings.getState().home.hidden ?? [];
    const hidden = r.hidden ? was.filter((x) => x !== r.id) : was.concat(r.id);
    saveHome({ hidden: hidden.length ? hidden : undefined });
  };
  const remove = (r: HomeRow): void => {
    const home = settings.getState().home;
    saveHome({
      custom: (home.custom ?? []).filter((c) => c.id !== r.id),
      order: home.order?.filter((x) => x !== r.id),
      hidden: home.hidden?.filter((x) => x !== r.id),
    });
    after(() => void setFocus('settings-home-add'));
  };
  return (
    <View testID="settings-home">
      <Line
        icon="plus"
        label={t.addRow}
        note={!keyed ? t.rowsNeedTmdb : full ? t.rowsMax.replace('{n}', String(MAX_CUSTOM)) : undefined}
        dim={full}
        chevron={!full}
        focusKey="settings-home-add"
        testID="settings-home-add"
        onPress={() => {
          if (!full) go({ page: keyed ? 'row' : 'about' }, 'settings-home-add');
        }}
      />
      {/* Numbered and moved in place (held OK, a drag); a row opens its sheet. */}
      <ReorderList
        items={rows}
        prefix="home-row"
        words={words}
        label={(r) => r.name}
        dim={(r) => r.hidden}
        renderBody={(r) => <RowName row={r} t={t} />}
        renderAside={(r, i) => (
          <AsideSwitch
            id={`home-row-${i}-on`}
            label={t.useLabel.replace('{name}', r.name)}
            on={!r.hidden}
            onPress={() => toggle(r)}
          />
        )}
        onPress={(_r, i) => setOpen(i)}
        onMove={(r, to) => {
          const ids = rows.map((x) => x.id);
          saveHome({ order: carried(ids, ids.indexOf(r.id), to) });
        }}
        testID="home-rows"
      />
      {ordered ? (
        <View style={{ flexDirection: 'row', marginTop: u.size(16, 32) }}>
          <Button label={t.resetOrder} focusKey="home-reset" testID="home-reset" onPress={() => setReset(true)} />
        </View>
      ) : null}
      {row && open !== undefined ? (
        <Sheet title={row.name} focusKey="home-sheet" onClose={() => setOpen(undefined)} testID="home-sheet">
          {open > 0 ? (
            <Line label={t.moveTop} focusKey="home-top" testID="home-top" onPress={() => move(row, 'top')} />
          ) : null}
          {row.custom ? null : (
            <Line
              label={row.hidden ? t.show : t.hide}
              focusKey="home-hide"
              testID="home-hide"
              onPress={() => {
                setOpen(undefined);
                toggle(row);
                after(() => void setFocus(`home-row-${open}`));
              }}
            />
          )}
          {row.custom ? (
            <>
              <Line
                label={t.editRow}
                focusKey="home-edit"
                testID="home-edit"
                onPress={() => {
                  setOpen(undefined);
                  go({ page: 'row', id: row.id }, `home-row-${open}`);
                }}
              />
              <Line
                label={t.removeRow}
                focusKey="home-remove"
                testID="home-remove"
                onPress={() => {
                  setOpen(undefined);
                  setRemoving(row);
                }}
              />
            </>
          ) : null}
        </Sheet>
      ) : null}
      {reset ? (
        <Confirm
          id="home-reset"
          title={t.resetOrderTitle}
          confirm={t.resetOrder}
          onConfirm={() => {
            saveHome({ order: undefined });
            after(() => void setFocus('home-row-0'));
          }}
          onClose={() => setReset(false)}
        />
      ) : null}
      {removing ? (
        <Confirm
          id="home-remove"
          title={t.removeTitle.replace('{name}', removing.name)}
          confirm={t.removeRow}
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(undefined)}
        />
      ) : null}
    </View>
  );
}

// ── The row form ──

const ROW_LANGS: readonly RowLang[] = ['it', 'en', 'es', 'fr', 'de', 'ja', 'ko', 'hi', 'zh', 'pt', 'tr'];
const SORTS = ['popular', 'rated', 'newest'] as const;
type Sort = (typeof SORTS)[number];
const ANY = 'any';
/** How long the filters rest before their preview is asked for. */
const PREVIEW_REST_MS = 400;
const PREVIEW_COUNT = 6;

interface Filters {
  type: MediaType;
  genre?: number;
  years?: Years;
  language?: string;
  provider?: number;
  sort: Sort;
}
type Preview =
  | { state: 'loading'; key: string }
  | { state: 'ready'; key: string; titles: Title[]; name?: string }
  | { state: 'failed'; key: string; error: 'previewFailed' | 'linkGone' };
type Choice = 'genre' | 'years' | 'language' | 'service' | 'order';

const yearsKey = (y: Years | undefined): string => (y ? `${y.from ?? ''}-${y.to ?? ''}` : ANY);
/** The row a pasted link makes here, or why it makes none (nothing when nothing was pasted). */
function readLink(
  text: string,
  t: SettingsStrings,
  supports: Catalog['supports'],
): { def?: Exclude<RowDef, { kind: 'discover' }>; error?: string } {
  if (!text.trim()) return {};
  const link = parseListLink(text);
  if (link && 'def' in link) return supports(link.def.kind) ? { def: link.def } : { error: t.linkMdbHere };
  // A page of a site it reads that is not a list, or a site it cannot read.
  const reads = link?.site === 'TMDB' || link?.site === 'MDBList';
  return { error: reads ? t.linkNotList : t.linkBad };
}

function discoverDef(f: Filters, region: string | undefined): RowDef {
  return {
    kind: 'discover',
    type: f.type,
    sort: f.sort,
    ...(f.genre !== undefined ? { genre: f.genre } : {}),
    ...(f.years ? { years: f.years } : {}),
    ...(f.language ? { language: f.language } : {}),
    ...(f.provider !== undefined && region ? { provider: { id: f.provider, region } } : {}),
  };
}

/** The page that makes a row (`id`: edits that custom row). Full screen, without the menu. */
export function RowForm({ id, t }: { id?: string; t: SettingsStrings }): ReactElement {
  const u = useUi();
  const lang = useLang();
  const catalog = useCatalog();
  const rows = useHomeRows();
  const editing = useMemo(
    () => (id ? (settings.getState().home.custom ?? []).find((c) => c.id === id) : undefined),
    [id],
  );
  const old = editing?.def;
  const [kind, setKind] = useState<'discover' | 'link'>(old && old.kind !== 'discover' ? 'link' : 'discover');
  const [filters, setFilters] = useState<Filters>(() =>
    old && old.kind === 'discover'
      ? {
          type: old.type,
          // The form offers no Oldest (only Movies' and Series' filters do).
          sort: old.sort === 'oldest' ? 'popular' : old.sort,
          genre: old.genre,
          years: old.years,
          language: old.language,
          provider: old.provider?.id,
        }
      : { type: 'movie', sort: 'popular' },
  );
  const [style, setStyle] = useState<CustomRow['style']>(editing?.style ?? 'poster');
  const [name, setName] = useState(editing?.name ?? '');
  /** The user typed a name: it stays whatever the choices become. */
  const [named, setNamed] = useState(!!editing);
  const [link, setLink] = useState(old && old.kind !== 'discover' ? listLink(old) : '');
  /** The list the link was checked as. */
  const [checked, setChecked] = useState<RowDef | undefined>(old && old.kind !== 'discover' ? old : undefined);
  const [linkError, setLinkError] = useState<string | undefined>();
  const [genres, setGenres] = useState<Option[]>([]);
  const [providers, setProviders] = useState<Option[]>([]);
  const [preview, setPreview] = useState<Preview | undefined>();
  useInitialFocus(`row-kind-${kind}`);

  // The choices of the chosen type, in the catalog's language.
  useEffect(() => {
    const ctl = new AbortController();
    catalog.genres(filters.type, ctl.signal).then(
      (g) => {
        if (ctl.signal.aborted) return;
        setGenres(g.map((x) => ({ ...x, name: genreName(x.name, lang) })));
        // A genre of the other type does not exist here.
        setFilters((f) => (f.genre === undefined || g.some((x) => x.id === f.genre) ? f : { ...f, genre: undefined }));
      },
      () => undefined,
    );
    if (catalog.region)
      catalog.providers(filters.type, ctl.signal).then(
        (p) => {
          if (!ctl.signal.aborted) setProviders(p);
        },
        () => undefined,
      );
    return () => ctl.abort();
  }, [catalog, filters.type, lang]);

  const def = kind === 'discover' ? discoverDef(filters, catalog.region) : checked;
  const key = def ? JSON.stringify(def) : '';
  const ctl = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => ctl.current?.abort(), []);
  const ask = (d: RowDef, k: string, rest: number): (() => void) => {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setPreview({ state: 'loading', key: k });
    const timer = setTimeout(() => {
      catalog.preview(d, c.signal).then(
        (r) => {
          if (!c.signal.aborted) setPreview({ state: 'ready', key: k, titles: r.titles, name: r.name });
        },
        (e: unknown) => {
          if (!c.signal.aborted)
            setPreview({
              state: 'failed',
              key: k,
              error: e instanceof CatalogError && e.status === 404 ? 'linkGone' : 'previewFailed',
            });
        },
      );
    }, rest);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  };
  // Filters: a preview once they rest. A read link: at once.
  useEffect(() => {
    if (!def) return undefined;
    return ask(def, key, kind === 'discover' ? PREVIEW_REST_MS : 0);
    // `def` is `key`'s value.
  }, [key, kind, catalog]);

  // A link is read once it rests: its kind comes from the link itself.
  const read = (): void => {
    const { def: d, error } = readLink(link, t, catalog.supports);
    setLinkError(error);
    // The same list again: its preview stays (or is asked again after a failure).
    if (d && checked && JSON.stringify(checked) === JSON.stringify(d) && preview?.state === 'failed')
      ask(d, JSON.stringify(d), 0);
    setChecked(d);
  };
  useEffect(() => {
    if (kind !== 'link') return undefined;
    const timer = setTimeout(read, PREVIEW_REST_MS);
    return () => clearTimeout(timer);
  }, [link, kind, catalog]);

  const shown = preview && preview.key === key ? preview : undefined;
  const ready = shown && shown.state === 'ready' && shown.titles.length > 0;
  const genre = genres.find((g) => g.id === filters.genre)?.name;
  const providerName = providers.find((p) => p.id === filters.provider)?.name;
  const fallback = def
    ? defaultRowName(
        def,
        { genre, provider: providerName, list: shown?.state === 'ready' ? shown.name : undefined },
        lang,
      )
    : '';
  const rowName = named ? name : fallback;

  const save = (): void => {
    if (!def || !ready) return;
    const home = settings.getState().home;
    const list = home.custom ?? [];
    const row: CustomRow = {
      id: `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: rowName.trim() || fallback,
      def,
      style,
    };
    if (editing && list.some((c) => c.id === editing.id)) {
      saveHome({
        custom: list.map((c) => (c.id === editing.id ? row : c)),
        order: home.order?.map((x) => (x === editing.id ? row.id : x)),
      });
    } else {
      // Among the rows as the page shows them, the add-ons' too: one left out of the order would go to the bottom.
      const order = orderWith(
        rows.map((r) => r.id),
        row.id,
      );
      saveHome({ custom: list.concat(row), order });
      toast(t.rowAdded, 'success');
    }
    nav.back();
  };

  // ── Choices ──
  const any = { value: ANY, label: t.any };
  const choices: Record<Choice, { options: ChoiceOption[]; value: string; onPick(v: string): void }> = {
    genre: {
      options: [any, ...genres.map((g) => ({ value: String(g.id), label: g.name }))],
      value: filters.genre === undefined ? ANY : String(filters.genre),
      onPick: (v) => setFilters((f) => ({ ...f, genre: v === ANY ? undefined : Number(v) })),
    },
    years: {
      options: [
        any,
        ...yearChoices(new Date().getFullYear()).map((y) => ({ value: yearsKey(y), label: yearsLabel(y, lang) })),
      ],
      value: yearsKey(filters.years),
      onPick: (v) =>
        setFilters((f) => ({
          ...f,
          years: yearChoices(new Date().getFullYear()).find((y) => yearsKey(y) === v),
        })),
    },
    language: {
      options: [any, ...ROW_LANGS.map((l) => ({ value: l, label: t.langNames[l] }))],
      value: filters.language ?? ANY,
      onPick: (v) => setFilters((f) => ({ ...f, language: v === ANY ? undefined : v })),
    },
    service: {
      options: [any, ...providers.map((p) => ({ value: String(p.id), label: p.name }))],
      value: filters.provider === undefined ? ANY : String(filters.provider),
      onPick: (v) => setFilters((f) => ({ ...f, provider: v === ANY ? undefined : Number(v) })),
    },
    order: {
      options: SORTS.map((s) => ({ value: s, label: sortName(t, s) })),
      value: filters.sort,
      onPick: (v) => setFilters((f) => ({ ...f, sort: v as Sort })),
    },
  };
  const line = (c: Choice, label: string, shown: string): ReactElement => (
    <ChoiceLine label={label} shown={shown} id={`row-${c}`} {...choices[c]} />
  );

  const gap = u.size(12, 24);
  const go = (
    <Button
      primary
      label={editing ? t.save : t.addRowGo}
      disabled={!ready}
      focusKey="row-go"
      testID="row-go"
      onPress={save}
    />
  );
  const show = kind === 'discover' || !!checked;
  return (
    <FormPage header={{ close: true, title: editing ? t.editRowTitle : t.newRow }} bar={go} testID="settings-row-form">
      <View style={{ marginBottom: gap }}>
        <Segmented
          focusKey="row-kind"
          value={kind}
          onChange={(k) => setKind(k)}
          options={[
            { id: 'discover', label: t.rowFilters, testID: 'row-kind-discover' },
            { id: 'link', label: t.rowLink, testID: 'row-kind-link' },
          ]}
        />
      </View>
      {kind === 'discover' ? (
        <>
          <Section label={t.rowType} />
          <Segmented
            focusKey="row-type"
            value={filters.type}
            onChange={(type) => setFilters((f) => ({ ...f, type }))}
            options={[
              { id: 'movie', label: t.movies, testID: 'row-type-movie' },
              { id: 'series', label: t.series, testID: 'row-type-series' },
            ]}
          />
          <View style={{ height: gap }} />
          <Group>
            {line('genre', t.genre, genre ?? t.any)}
            {line('years', t.years, filters.years ? yearsLabel(filters.years, lang) : t.any)}
            {line(
              'language',
              t.language,
              filters.language ? (t.langNames[filters.language as RowLang] ?? filters.language) : t.any,
            )}
            {catalog.region ? line('service', t.service, providerName ?? t.any) : null}
            {line('order', t.order, sortName(t, filters.sort))}
          </Group>
        </>
      ) : (
        <TextField
          label={t.listLink}
          value={link}
          onChangeText={(v) => {
            setLink(v);
            setLinkError(undefined);
            setChecked(undefined);
          }}
          keyboard="url"
          placeholder="https://www.themoviedb.org/…"
          focusKey="row-link"
          testID="row-link"
          then="row-go"
          note={catalog.supports('mdblist') ? t.listNote : t.listNoteWeb}
          error={linkError}
        />
      )}
      {kind === 'link' ? (
        <View style={{ flexDirection: 'row' }}>
          <PhoneInput
            title={t.listLink}
            fields={[{ id: 'url', label: t.listLink, url: true }]}
            onValues={(v) => {
              if (!v.url) return;
              setLink(v.url);
              setLinkError(undefined);
              setChecked(undefined);
              after(() => void setFocus('row-link'));
            }}
            focusKey="row-phone"
          />
        </View>
      ) : null}
      {show ? (
        <>
          <Section label={t.cards} />
          <Segmented
            focusKey="row-style"
            value={style}
            onChange={(s) => setStyle(s)}
            options={[
              { id: 'poster', label: t.posters, testID: 'row-style-poster' },
              { id: 'wide', label: t.wide, testID: 'row-style-wide' },
            ]}
          />
          <Section label={t.rowName} />
          <TextField
            label={t.rowName}
            hideLabel
            value={rowName}
            onChangeText={(v) => {
              setName(v);
              setNamed(!!v);
            }}
            focusKey="row-name"
            then="row-go"
            testID="row-name"
          />
          <Section label={t.preview} />
          <PreviewStrip
            preview={shown}
            t={t}
            width={(u.stacked ? u.width : u.px(1000) + 2 * u.gutter) - 2 * u.gutter}
          />
        </>
      ) : null}
      {u.stacked ? null : <View style={{ marginTop: gap * 2, flexDirection: 'row' }}>{go}</View>}
    </FormPage>
  );
}

const sortName = (t: SettingsStrings, s: Sort): string =>
  s === 'popular' ? t.sortPopular : s === 'rated' ? t.sortRated : t.sortNewest;

/** The first posters of the row (or its skeleton, or why there are none). Not focusable: it only shows. */
function PreviewStrip({
  preview,
  t,
  width,
}: {
  preview: Preview | undefined;
  t: SettingsStrings;
  width: number;
}): ReactElement | null {
  const u = useUi();
  const gap = u.size(8, 20);
  const w = Math.floor((width - gap * (PREVIEW_COUNT - 1)) / PREVIEW_COUNT);
  const h = Math.round(w * 1.5);
  if (!preview || preview.state === 'loading')
    return (
      <Pulse style={{ flexDirection: 'row' }} testID="row-preview-loading">
        {Array.from({ length: PREVIEW_COUNT }, (_, i) => (
          <Skel key={i} w={w} h={h} r={u.radius.poster} style={i ? { marginLeft: gap } : undefined} />
        ))}
      </Pulse>
    );
  if (preview.state === 'failed' || !preview.titles.length)
    return (
      <Text
        variant="body"
        tone={preview.state === 'failed' ? 'bone' : 'ash'}
        testID={preview.state === 'failed' ? 'row-preview-failed' : 'row-preview-empty'}
      >
        {preview.state === 'failed' ? t[preview.error] : t.previewEmpty}
      </Text>
    );
  return (
    <View style={{ flexDirection: 'row' }} testID="row-preview">
      {preview.titles.slice(0, PREVIEW_COUNT).map((x, i) => (
        <View key={x.id} style={i ? { marginLeft: gap } : undefined}>
          <Poster name={x.name} image={x.poster} width={w} height={h} focused={false} />
        </View>
      ))}
    </View>
  );
}
