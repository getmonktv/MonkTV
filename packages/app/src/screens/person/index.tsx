// A person's page (params.id: a TMDB person id; name and photo from the cast card for the first paint), as ARVIO's
// PersonModal: the photo, name, birth and place, the biography, then their best known titles and every title they
// made, newest first. A title opens its page; Back returns to the same card. On a wide screen the photo and facts sit
// on the left of the biography; on a phone everything is stacked and centred.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type HostInstance, type ScrollViewInstance } from 'react-native';
import type { Catalog, Credit, PersonDetail } from '@monktv/catalog';
import { formatDate, useLang, useStrings, type Lang } from '../../i18n';
import { nav, type Params } from '../../nav';
import { openTitle, useCatalog } from '../../state';
import {
  BackButton,
  Button,
  FocusGroup,
  Img,
  Pulse,
  RevealContext,
  Row,
  Skel,
  Text,
  color,
  getCurrentFocusKey,
  ringRoom,
  type CardItem,
  type Measurable,
} from '../../ui';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { strings } from './strings';

interface PersonSaved {
  focus?: string;
}

// People asked this run, per catalog: Back to a person shows them at once.
const known = new WeakMap<Catalog, Map<number, PersonDetail>>();
const keptOf = (c: Catalog): Map<number, PersonDetail> => {
  let m = known.get(c);
  if (!m) known.set(c, (m = new Map()));
  return m;
};

/** "12 May 1970" from an ISO date (noon: the same day in every time zone). */
const day = (iso: string, lang: Lang): string => formatDate(`${iso}T12:00:00`, lang);

/** A credit's card: the 16:9 art (a poster when it has none), the year and the role under the title. */
function cards(list: readonly Credit[], director: string): CardItem[] {
  return list.map((c) => {
    const sub = [c.year ? String(c.year) : '', c.director ? director : c.role || ''].filter(Boolean).join(' · ');
    const image = c.backdrop ?? c.poster;
    return { id: c.id, title: c.name, ...(image ? { image } : {}), ...(sub ? { sub } : {}) };
  });
}

export default function PersonScreen({ params, saved, save }: ScreenProps<Params, PersonSaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const lang = useLang();
  const t = useStrings(strings);
  const catalog = useCatalog();
  const id = typeof params.id === 'number' ? params.id : Number(params.id) || 0;
  const [person, setPerson] = useState<PersonDetail | undefined>(() => keptOf(catalog).get(id));
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    const had = keptOf(catalog).get(id);
    if (had) {
      setPerson(had);
      return undefined;
    }
    const ctl = new AbortController();
    setFailed(false);
    catalog.person(id, ctl.signal).then(
      (p) => {
        keptOf(catalog).set(id, p);
        if (!ctl.signal.aborted) setPerson(p);
      },
      () => {
        if (!ctl.signal.aborted) setFailed(true);
      },
    );
    return () => ctl.abort();
  }, [catalog, id, tries]);

  const knownFor = useMemo(() => cards(person?.knownFor ?? [], t.director), [person, t]);
  const credits = useMemo(() => cards(person?.credits ?? [], t.director), [person, t]);
  useInitialFocus(saved?.focus ?? (knownFor.length ? 'person-known-0' : 'person-all-0'), !!person);

  const onPress = useCallback(
    (row: string, pos: number) => {
      const p = person;
      const c = p && (row === 'person-known' ? p.knownFor : p.credits)[pos];
      if (!c) return;
      const focus = getCurrentFocusKey();
      save(focus ? { focus } : {});
      openTitle(c);
      nav.push('title', { id: c.id });
    },
    [person, save],
  );
  const noop = useCallback(() => undefined, []);

  // The page scrolls to what the remote focuses: it stays at the top while that fits (the photo and the biography
  // stay in view), else the focused row comes to the middle.
  const scroll = useRef<ScrollViewInstance>(null);
  const body = useRef<HostInstance>(null);
  const viewH = useRef(0);
  const reveal = useCallback(
    (node: Measurable) => {
      if (!body.current) return;
      node.measureLayout(
        body.current,
        (_x, top, _w, h) => {
          const fits = top + h + ringRoom(u) <= viewH.current;
          scroll.current?.scrollTo({ y: fits ? 0 : Math.max(0, top + h / 2 - viewH.current / 2), animated: false });
        },
        () => undefined,
      );
    },
    [u],
  );

  const name = person?.name ?? (typeof params.name === 'string' ? params.name : '');
  const photo = person?.photo ?? (typeof params.photo === 'string' ? params.photo : undefined);
  const life = person?.birthday
    ? person.deathday
      ? `${day(person.birthday, lang)} – ${day(person.deathday, lang)}`
      : day(person.birthday, lang)
    : undefined;
  const stacked = u.stacked;
  const side = stacked ? Math.round(u.width * 0.36) : u.px(240);
  const gap = stacked ? 16 : u.px(40);

  const facts = (
    <View style={stacked ? { alignItems: 'center' } : { width: side }}>
      <View
        style={{
          width: side,
          height: side,
          borderRadius: u.radius.poster,
          overflow: 'hidden',
          backgroundColor: color.stone,
          borderWidth: 1,
          borderColor: color.hairline,
          alignItems: 'center',
          justifyContent: 'center',
        }}
        testID="person-photo"
      >
        {photo ? null : (
          <Text variant="title" tone="ash">
            {name.slice(0, 1)}
          </Text>
        )}
        <Img uri={photo} width={side} height={side} />
      </View>
      <Text
        variant={stacked ? 'title' : 'heading'}
        numberOfLines={2}
        style={{ marginTop: stacked ? 14 : u.px(24), textAlign: stacked ? 'center' : 'left' }}
        testID="person-name"
      >
        {name}
      </Text>
      {life ? (
        <Text variant="caption" tone="ash" style={{ marginTop: stacked ? 4 : u.px(8) }} testID="person-born">
          {life}
        </Text>
      ) : null}
      {person?.placeOfBirth ? (
        <Text
          variant="caption"
          tone="ash"
          numberOfLines={2}
          style={{ marginTop: stacked ? 2 : u.px(4), textAlign: stacked ? 'center' : 'left' }}
        >
          {person.placeOfBirth}
        </Text>
      ) : null}
    </View>
  );

  const about = person ? (
    person.biography ? (
      <View style={stacked ? { marginTop: 20 } : { flex: 1, marginLeft: gap }}>
        <Text variant="heading" accessibilityRole="header" style={{ marginBottom: stacked ? 8 : u.px(16) }}>
          {t.biography}
        </Text>
        <Text variant="body" tone="ash" numberOfLines={stacked ? undefined : 8} testID="person-bio">
          {person.biography}
        </Text>
      </View>
    ) : null
  ) : failed ? (
    <View style={stacked ? { marginTop: 20 } : { flex: 1, marginLeft: gap }}>
      <Text variant="body" style={{ marginBottom: stacked ? 12 : u.px(24) }} testID="person-failed">
        {t.failed}
      </Text>
      <FocusGroup style={{ flexDirection: 'row' }}>
        <Button label={t.retry} focusKey="person-retry" onPress={() => setTries((n) => n + 1)} testID="person-retry" />
      </FocusGroup>
    </View>
  ) : (
    <Pulse style={stacked ? { marginTop: 20 } : { flex: 1, marginLeft: gap }} testID="person-loading">
      <Skel
        w={stacked ? 140 : u.px(220)}
        h={stacked ? 18 : u.px(30)}
        style={{ marginBottom: stacked ? 12 : u.px(20) }}
      />
      {[1, 0.95, 0.9, 0.6].map((f, k) => (
        <Skel
          key={k}
          w={Math.round((stacked ? u.width - u.gutter * 2 : u.px(900)) * f)}
          h={stacked ? 12 : u.px(20)}
          style={{ marginBottom: stacked ? 10 : u.px(14) }}
        />
      ))}
    </Pulse>
  );

  const loading = !person && !failed;
  const row = (key: 'known' | 'all', title: string, items: CardItem[]): ReactElement | null =>
    loading || items.length ? (
      <View style={{ marginTop: stacked ? 16 : u.px(32) }}>
        <Row
          id={`person-${key}`}
          focusPrefix={`person-${key}`}
          title={title}
          shape="wide"
          items={loading ? undefined : items}
          inset={u.gutter}
          mounted
          images
          onFocusItem={noop}
          onPressItem={onPress}
        />
      </View>
    ) : null;

  return (
    <View style={{ flex: 1 }} testID="screen-person">
      {/* Touch screens have no Back key on iOS: a bar above the page on a phone, the button at the top left on wide
          screens (as the title page). A TV has the remote's Back. */}
      {stacked ? (
        <View style={{ height: frame.top + 56, paddingTop: frame.top, paddingLeft: 12, justifyContent: 'center' }}>
          <BackButton />
        </View>
      ) : null}
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        onLayout={(e) => {
          viewH.current = e.nativeEvent.layout.height;
        }}
      >
        <RevealContext.Provider value={reveal}>
          <View
            ref={body}
            style={{
              paddingTop: stacked ? ringRoom(u) : frame.top + u.px(64),
              paddingBottom: frame.bottom + (stacked ? 24 : u.px(64)),
            }}
          >
            <View
              style={{
                flexDirection: stacked ? 'column' : 'row',
                alignItems: stacked ? 'stretch' : 'flex-start',
                paddingHorizontal: u.gutter,
              }}
            >
              {facts}
              {about}
            </View>
            {row('known', t.knownFor, knownFor)}
            {row('all', t.filmography, credits)}
          </View>
        </RevealContext.Provider>
      </ScrollView>
      {u.tv || stacked ? null : (
        <View style={{ position: 'absolute', top: frame.top + ringRoom(u), left: 12 }}>
          <BackButton />
        </View>
      )}
    </View>
  );
}
