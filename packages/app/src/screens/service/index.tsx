// A streaming service's page (params.id: its TMDB watch provider id; name and logo from its Home tile), as ARVIO's
// service pages: rows of what it streams in the catalog's region, popular, new and top rated, series and movies (TMDB
// discover with the provider and region). A title opens its page; Back returns to the same card.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { MediaType, Row as CatalogRow, Title } from '@monktv/catalog';
import { useStrings } from '../../i18n';
import { nav, type Params } from '../../nav';
import { openTitle, useCatalog } from '../../state';
import {
  BackButton,
  Button,
  FocusGroup,
  Img,
  Row,
  ScrollPage,
  Text,
  color,
  getCurrentFocusKey,
  ringRoom,
  type CardItem,
} from '../../ui';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { firstRow } from '../home/model';
import { strings } from './strings';

interface ServiceSaved {
  focus?: string;
}

type Sort = 'popular' | 'newest' | 'rated';
const ROWS: readonly { key: string; type: MediaType; sort: Sort }[] = [
  { key: 'popular-series', type: 'series', sort: 'popular' },
  { key: 'popular-movie', type: 'movie', sort: 'popular' },
  { key: 'new-series', type: 'series', sort: 'newest' },
  { key: 'new-movie', type: 'movie', sort: 'newest' },
  { key: 'rated-series', type: 'series', sort: 'rated' },
  { key: 'rated-movie', type: 'movie', sort: 'rated' },
];
const MAX_PAGES = 3;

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
  const dataNow = useRef(data);
  dataNow.current = data;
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

  const items = useMemo(() => {
    const out: Record<string, CardItem[]> = {};
    for (const r of ROWS) {
      const d = data[r.key];
      if (d)
        out[r.key] = d.titles.map((x) => ({
          id: x.id,
          title: x.name,
          of: x,
          ...(x.poster ? { image: x.poster } : {}),
        }));
    }
    return out;
  }, [data]);
  const failed = ROWS.every((r) => data[r.key] === null);
  // The first row with titles, once the rows before it answered (a failed one is skipped).
  const firstAt = firstRow(ROWS.length, (i) => (data[ROWS[i]!.key] === null ? [] : items[ROWS[i]!.key]));
  const first = firstAt >= 0 ? ROWS[firstAt]!.key : undefined;
  useInitialFocus(saved?.focus ?? (first ? `service-${first}-0` : undefined), !!first);

  const onPress = useCallback(
    (rowId: string, pos: number) => {
      const title = data[rowId.slice('service-'.length)]?.titles[pos];
      if (!title) return;
      const focus = getCurrentFocusKey();
      save(focus ? { focus } : {});
      openTitle(title);
      nav.push('title', { id: title.id });
    },
    [data, save],
  );
  const onEnd = useCallback((rowId: string) => load(rowId.slice('service-'.length), true), [load]);
  const noop = useCallback(() => undefined, []);

  const titles: Record<string, string> = {
    'popular-series': t.popularSeries,
    'popular-movie': t.popularMovies,
    'new-series': t.newSeries,
    'new-movie': t.newMovies,
    'rated-series': t.ratedSeries,
    'rated-movie': t.ratedMovies,
  };
  const stacked = u.stacked;
  const tile = stacked ? 56 : u.px(96);
  return (
    <View style={{ flex: 1 }} testID="screen-service">
      {/* Touch screens have no Back key on iOS: a bar above the page on a phone, the button at the top left on wide
          screens (as the title page). A TV has the remote's Back. */}
      {stacked ? (
        <View style={{ height: frame.top + 56, paddingTop: frame.top, paddingLeft: 12, justifyContent: 'center' }}>
          <BackButton />
        </View>
      ) : null}
      {/* The page stays at its top while the focused row fits there: the service's name stays in view. */}
      <ScrollPage
        keepTop
        contentStyle={{
          paddingTop: stacked ? 0 : frame.top + u.px(64),
          paddingBottom: frame.bottom + (stacked ? 24 : u.px(64)),
        }}
      >
        <View
          style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: u.gutter - ringRoom(u) }}
          testID="service-header"
        >
          <View
            style={{
              width: tile,
              height: tile,
              borderRadius: u.radius.poster,
              overflow: 'hidden',
              backgroundColor: color.stone,
              marginRight: stacked ? 14 : u.px(28),
            }}
          >
            <Img uri={logo} width={tile} height={tile} />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="title" numberOfLines={1} testID="service-name">
              {name}
            </Text>
            <Text variant="caption" tone="ash" style={{ marginTop: stacked ? 4 : u.px(8) }} testID="service-source">
              {t.source}
            </Text>
          </View>
        </View>
        {failed ? (
          <View style={{ paddingHorizontal: u.gutter - ringRoom(u), marginTop: stacked ? 20 : u.px(40) }}>
            <Text variant="body" style={{ marginBottom: stacked ? 12 : u.px(24) }} testID="service-failed">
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
        ) : (
          ROWS.map((r) =>
            data[r.key] === null || (data[r.key] && !items[r.key]?.length) ? null : (
              // Across the whole width: the page's ring room is the row's own.
              <View key={r.key} style={{ marginTop: stacked ? 12 : u.px(24), marginHorizontal: -ringRoom(u) }}>
                <Row
                  id={`service-${r.key}`}
                  focusPrefix={`service-${r.key}`}
                  title={titles[r.key]!}
                  shape="poster"
                  items={items[r.key]}
                  inset={u.gutter}
                  mounted
                  images
                  onFocusItem={noop}
                  onPressItem={onPress}
                  onEndReached={onEnd}
                />
              </View>
            ),
          )
        )}
      </ScrollPage>
      {u.tv || stacked ? null : (
        <View style={{ position: 'absolute', top: frame.top + ringRoom(u), left: 12 }}>
          <BackButton />
        </View>
      )}
    </View>
  );
}
