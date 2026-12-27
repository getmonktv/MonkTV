// A streaming service's page (params.id: its TMDB watch provider id; name and logo from its Home tile): rows of what
// it streams in the catalog's region, popular, new and top rated, series and movies (TMDB discover with the provider
// and region). A title opens its page; Back returns to the same card.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { MediaType, Row as CatalogRow, Title } from '@monktv/catalog';
import { useStrings } from '../../i18n';
import { useLatest, type Params } from '../../nav';
import { useAvailable, useCatalog } from '../../state';
import { BackPage, Button, FocusGroup, Img, Row, Text, color, getCurrentFocusKey, type CardItem } from '../../ui';
import { showTitle, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { firstRow } from '../home/model';
import { strings } from './strings';

interface ServiceSaved {
  focus?: string;
}

type Sort = 'popular' | 'newest' | 'rated';
const ROWS: readonly {
  key: string;
  label: 'popularSeries' | 'popularMovies' | 'newSeries' | 'newMovies' | 'ratedSeries' | 'ratedMovies';
  type: MediaType;
  sort: Sort;
}[] = [
  { key: 'popular-series', label: 'popularSeries', type: 'series', sort: 'popular' },
  { key: 'popular-movie', label: 'popularMovies', type: 'movie', sort: 'popular' },
  { key: 'new-series', label: 'newSeries', type: 'series', sort: 'newest' },
  { key: 'new-movie', label: 'newMovies', type: 'movie', sort: 'newest' },
  { key: 'rated-series', label: 'ratedSeries', type: 'series', sort: 'rated' },
  { key: 'rated-movie', label: 'ratedMovies', type: 'movie', sort: 'rated' },
];
const MAX_PAGES = 3;

/** A row's cards, made once per list of titles: a page that answers for one row redraws no card in the others. */
const cardsOf = new WeakMap<readonly Title[], readonly CardItem[]>();
function cards(titles: readonly Title[]): readonly CardItem[] {
  let out = cardsOf.get(titles);
  if (!out) {
    out = titles.map((x): CardItem => {
      const item: CardItem = { id: x.id, title: x.name, of: x };
      if (x.poster) item.image = x.poster;
      return item;
    });
    cardsOf.set(titles, out);
  }
  return out;
}

interface Loaded {
  titles: Title[];
  page: number;
  done: boolean;
}

export default function ServiceScreen({ params, saved, save }: ScreenProps<Params, ServiceSaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const catalog = useCatalog();
  const id = Number(params.id) || 0;
  const name = typeof params.name === 'string' ? params.name : '';
  const logo = typeof params.logo === 'string' ? params.logo : undefined;
  const region = catalog.region;

  const rows = useMemo(
    (): { key: string; row: CatalogRow | undefined }[] =>
      ROWS.map((r) => ({
        key: r.key,
        row: region
          ? catalog.customRow(`service-${id}-${r.key}`, {
              kind: 'discover',
              type: r.type,
              provider: { id, region },
              sort: r.sort,
            })
          : undefined,
      })),
    [catalog, id, region],
  );
  const [data, setData] = useState<Record<string, Loaded | null>>({});
  const [tries, setTries] = useState(0);
  const asking = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const map = asking.current;
    return () => {
      map.forEach((c) => c.abort());
      map.clear();
    };
  }, []);
  const dataNow = useLatest(data);
  const load = useCallback(
    (key: string, more: boolean) => {
      const r = rows.find((x) => x.key === key)?.row;
      const cur = dataNow.current[key];
      if (!r || asking.current.has(key) || (cur !== undefined && (!more || !cur || cur.done))) return;
      const page = cur ? cur.page + 1 : 1;
      if (page > MAX_PAGES) return;
      const ctl = new AbortController();
      asking.current.set(key, ctl);
      r.load(page, ctl.signal).then(
        (titles) => {
          asking.current.delete(key);
          if (ctl.signal.aborted) return;
          setData((x) => {
            const old = x[key];
            const seen = new Set(old ? old.titles.map((y) => y.id) : []);
            const add = titles.filter((y) => !seen.has(y.id));
            return { ...x, [key]: { titles: (old ? old.titles : []).concat(add), page, done: !add.length } };
          });
        },
        () => {
          asking.current.delete(key);
          if (!ctl.signal.aborted) setData((x) => ({ ...x, [key]: x[key] ?? null }));
        },
      );
    },
    [rows],
  );
  useEffect(() => {
    for (const r of rows) load(r.key, false);
  }, [rows, load, tries]);

  // Without the titles none of the sources has (Hide unavailable): a row's skeleton stays until its answers are known.
  const avail = useAvailable();
  const shown = useMemo(() => {
    const out: Record<string, readonly Title[]> = {};
    for (const r of ROWS) {
      const d = data[r.key];
      const titles = d && avail.shown(d.titles);
      if (titles) out[r.key] = titles;
    }
    return out;
  }, [data, avail]);
  const items: Record<string, readonly CardItem[]> = {};
  for (const r of ROWS) {
    const d = shown[r.key];
    if (d) items[r.key] = cards(d);
  }
  const failed = ROWS.every((r) => data[r.key] === null);
  // Every row answered and none has a title to show (Hide unavailable).
  const none = ROWS.every((r) => data[r.key] === null || items[r.key]?.length === 0);
  // The first row with titles, once the rows before it answered (a failed one is skipped).
  const firstAt = firstRow(ROWS.length, (i) => (data[ROWS[i]!.key] === null ? [] : items[ROWS[i]!.key]));
  const first = firstAt >= 0 ? ROWS[firstAt]!.key : undefined;
  useInitialFocus(
    failed ? 'service-retry' : (saved?.focus ?? (first ? `service-${first}-0` : undefined)),
    failed || !!first,
  );

  const shownNow = useLatest(shown);
  const onPress = useCallback(
    (rowId: string, pos: number) => {
      const title = shownNow.current[rowId.slice('service-'.length)]?.[pos];
      if (!title) return;
      const focus = getCurrentFocusKey();
      save(focus ? { focus } : {});
      showTitle(title);
    },
    [save],
  );
  const onEnd = useCallback((rowId: string) => load(rowId.slice('service-'.length), true), [load]);

  const tile = u.size(56, 96);
  return (
    <BackPage top={frame.top} bottom={frame.bottom} testID="screen-service">
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: u.gutter }} testID="service-header">
        <View
          style={{
            width: tile,
            height: tile,
            borderRadius: u.radius.poster,
            overflow: 'hidden',
            backgroundColor: color.stone,
            marginRight: u.size(14, 28),
          }}
        >
          <Img uri={logo} width={tile} height={tile} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="title" numberOfLines={1} testID="service-name">
            {name}
          </Text>
          <Text variant="caption" tone="ash" style={{ marginTop: u.size(4, 8) }} testID="service-source">
            {t.source}
          </Text>
        </View>
      </View>
      {failed ? (
        <View style={{ paddingHorizontal: u.gutter, marginTop: u.size(20, 40) }}>
          <Text variant="body" style={{ marginBottom: u.size(12, 24) }} testID="service-failed">
            {t.failed}
          </Text>
          <FocusGroup style={{ flexDirection: 'row' }}>
            <Button
              label={t.retry}
              focusKey="service-retry"
              testID="service-retry"
              onPress={() => {
                dataNow.current = {};
                setData({});
                setTries((n) => n + 1);
              }}
            />
          </FocusGroup>
        </View>
      ) : none ? (
        <Text
          variant="body"
          tone="ash"
          style={{ paddingHorizontal: u.gutter, marginTop: u.size(20, 40) }}
          testID="service-empty"
        >
          {t.none}
        </Text>
      ) : (
        ROWS.map((r) =>
          data[r.key] === null || (items[r.key] && !items[r.key]!.length) ? null : (
            <View key={r.key} style={{ marginTop: u.size(12, 24) }}>
              <Row
                id={`service-${r.key}`}
                focusPrefix={`service-${r.key}`}
                title={t[r.label]}
                shape="poster"
                items={items[r.key]}
                inset={u.gutter}
                mounted
                images
                onPressItem={onPress}
                onEndReached={onEnd}
              />
            </View>
          ),
        )
      )}
    </BackPage>
  );
}
