// A person's page (params.id: a TMDB person id; name and photo from the cast card for the first paint): the photo,
// name, birth and place, the biography, then their best known titles and every title they made, newest first. A title
// opens its page; Back returns to the same card. On a wide screen the photo is on the left and the name heads the text
// beside it; on a phone everything is stacked and centred.
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Credit, PersonDetail } from '@monktv/catalog';
import { formatShortDate, plural, useLang, useStrings, type Lang } from '../../i18n';
import { useLatest, type Params } from '../../nav';
import { lru } from '../../platform';
import { perCatalog, useAvailable, useCatalog } from '../../state';
import {
  BackPage,
  Button,
  FocusGroup,
  Img,
  Pulse,
  Row,
  Skel,
  Text,
  color,
  getCurrentFocusKey,
  type CardItem,
} from '../../ui';
import { showTitle, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { strings } from './strings';

// The last people opened, per catalog: Back to a person shows them at once.
const keptOf = perCatalog(() => lru<number, PersonDetail>(10));

/** Wide screens: the lines of the biography, which with the name end level with the portrait. */
const BIO_LINES = 8;

/** "12 Mar 1970" from an ISO date, kept on one line. */
const day = (iso: string, lang: Lang): string => formatShortDate(iso, lang).replace(/ /g, '\u00a0');

/** Whole years from one ISO date to another (today when `to` is missing). */
function years(from: string, to?: string): number {
  const a = new Date(`${from}T12:00:00`);
  const b = to ? new Date(`${to}T12:00:00`) : new Date();
  const n = b.getFullYear() - a.getFullYear();
  return b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate()) ? n - 1 : n;
}

/** The biography's first sentence (the lead, in text colour) and the rest. */
function lead(bio: string): [string, string] {
  const m = /^[\s\S]{20,}?[.!?](?=\s+\p{Lu})/u.exec(bio);
  return m ? [m[0], bio.slice(m[0].length)] : [bio, ''];
}

/** A credit's card: the 16:9 art (a poster when it has none), the year and the role under the title. */
function cards(list: readonly Credit[], director: string): CardItem[] {
  return list.map((c) => ({
    id: c.id,
    title: c.name,
    of: c,
    image: c.backdrop ?? c.poster,
    sub: [c.year, c.director ? director : c.role].filter(Boolean).join(' · ') || undefined,
  }));
}

export default function PersonScreen({ params, saved, save }: ScreenProps<Params, { focus?: string }>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const lang = useLang();
  const t = useStrings(strings);
  const catalog = useCatalog();
  const id = Number(params.id) || 0;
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

  // Without the titles none of the sources has (Hide unavailable): the rows wait for their answers.
  const avail = useAvailable();
  const knownList = person ? avail.shown(person.knownFor) : undefined;
  const creditList = person ? avail.shown(person.credits) : undefined;
  const knownFor = useMemo(() => cards(knownList ?? [], t.director), [knownList, t]);
  const credits = useMemo(() => cards(creditList ?? [], t.director), [creditList, t]);
  const listed = !!knownList && !!creditList;
  useInitialFocus(
    failed ? 'person-retry' : (saved?.focus ?? (knownFor.length ? 'person-known-0' : 'person-all-0')),
    failed || listed,
  );

  const lists = useLatest({ knownList, creditList });
  const onPress = useCallback(
    (row: string, pos: number) => {
      const { knownList: k, creditList: c0 } = lists.current;
      const c = (row === 'person-known' ? k : c0)?.[pos];
      if (!c) return;
      const focus = getCurrentFocusKey();
      save(focus ? { focus } : {});
      showTitle(c);
    },
    [save],
  );

  const name = person?.name ?? (typeof params.name === 'string' ? params.name : '');
  const photo = person?.photo ?? (typeof params.photo === 'string' ? params.photo : undefined);
  // "12 Mar 1960 · 66 years old"; for someone who died, both dates and the age they reached ("aged 80").
  const life = person?.birthday
    ? person.deathday
      ? `${day(person.birthday, lang)} – ${day(person.deathday, lang)} · ${plural(years(person.birthday, person.deathday), lang, t.agedAtDeath)}`
      : `${day(person.birthday, lang)} · ${plural(years(person.birthday), lang, t.age)}`
    : undefined;
  const job = person?.department ? t.departments[person.department]?.[person.female ? 1 : 0] : undefined;
  const stacked = u.stacked;
  // A wide screen has the room for the whole portrait (2:3), as tall as the text beside it; a phone keeps the square.
  const side = stacked ? Math.round(Math.min(u.width, u.height) * 0.36) : u.px(300);
  const tall = stacked ? side : Math.round(side * 1.5);
  const bodyLine = u.type.body.lineHeight as number;
  const captionLine = u.type.caption.lineHeight as number;

  const portrait = (
    <View
      style={{
        width: side,
        height: tall,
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
      <Img uri={photo} width={side} height={tall} />
    </View>
  );
  const heading = (
    <Text
      variant={stacked ? 'title' : 'display'}
      numberOfLines={2}
      accessibilityRole="header"
      style={stacked ? { marginTop: 14, textAlign: 'center' } : undefined}
      testID="person-name"
    >
      {name}
    </Text>
  );
  const jobLine = job ? (
    <Text variant="body" style={{ marginTop: u.size(2, 4) }} testID="person-job">
      {job}
    </Text>
  ) : null;

  const bio = useMemo(() => lead(person?.biography ?? ''), [person?.biography]);
  const biography = person?.biography ? (
    <Text variant="body" tone="ash" numberOfLines={stacked ? undefined : BIO_LINES} testID="person-bio">
      <Text variant="body">{bio[0]}</Text>
      {bio[1]}
    </Text>
  ) : null;
  const failure = failed ? (
    <View style={{ marginTop: u.size(20, 24) }}>
      <Text variant="body" style={{ marginBottom: u.size(12, 24) }} testID="person-failed">
        {t.failed}
      </Text>
      <FocusGroup style={{ flexDirection: 'row' }}>
        <Button label={t.retry} focusKey="person-retry" onPress={() => setTries((n) => n + 1)} testID="person-retry" />
      </FocusGroup>
    </View>
  ) : null;
  /** A line of text still to come, as tall as the text (`line`). */
  const bar = (k: number, w: number, line: number): ReactElement => (
    <Skel key={k} w={Math.round(w)} h={u.size(12, 20)} style={{ marginBottom: line - u.size(12, 20) }} />
  );
  const head = stacked ? (
    <>
      <View style={{ alignItems: 'center' }}>
        {portrait}
        {heading}
        {jobLine}
        {life ? (
          <Text variant="caption" tone="ash" style={{ marginTop: 4, textAlign: 'center' }} testID="person-born">
            {life}
          </Text>
        ) : null}
        {person?.placeOfBirth ? (
          <Text variant="caption" tone="ash" numberOfLines={2} style={{ marginTop: 2, textAlign: 'center' }}>
            {person.placeOfBirth}
          </Text>
        ) : null}
      </View>
      {biography ? (
        <View style={{ marginTop: 20 }}>
          <Text variant="heading" accessibilityRole="header" style={{ marginBottom: 8 }}>
            {t.biography}
          </Text>
          {biography}
        </View>
      ) : person ? null : (
        (failure ?? (
          <Pulse style={{ marginTop: 20 }} testID="person-loading">
            <Skel w={140} h={18} style={{ marginBottom: 12 }} />
            {[1, 0.95, 0.9, 0.6].map((f, k) => bar(k, (u.width - u.gutter * 2) * f, bodyLine))}
          </Pulse>
        ))
      )}
    </>
  ) : (
    <View style={{ flexDirection: 'row' }}>
      {portrait}
      <View style={{ flex: 1, marginLeft: u.px(40) }}>
        {heading}
        {jobLine}
        {life || person?.placeOfBirth ? (
          <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginTop: u.px(8) }}>
            {life ? (
              <Text variant="caption" tone="ash" testID="person-born">
                {life}
              </Text>
            ) : null}
            {life && person?.placeOfBirth ? ' · ' : ''}
            {person?.placeOfBirth}
          </Text>
        ) : null}
        {biography ? (
          <View style={{ marginTop: u.px(20) }}>{biography}</View>
        ) : person ? null : (
          (failure ?? (
            // As tall as the longest text: the rows below stay where they are when it comes.
            <Pulse
              style={{ marginTop: u.px(12), height: bodyLine * (BIO_LINES + 1) + captionLine + u.px(20) }}
              testID="person-loading"
            >
              {bar(0, u.px(160), bodyLine)}
              {bar(1, u.px(480), captionLine + u.px(20))}
              {[1, 0.95, 1, 0.9, 0.6].map((f, k) => bar(k + 2, u.px(1100) * f, bodyLine))}
            </Pulse>
          ))
        )}
      </View>
    </View>
  );

  const loading = (!person && !failed) || (!!person && !listed);
  const row = (key: 'known' | 'all', title: string, items: CardItem[]): ReactElement | null =>
    loading || items.length ? (
      <View style={{ marginTop: u.size(16, 32) }}>
        <Row
          id={`person-${key}`}
          focusPrefix={`person-${key}`}
          title={title}
          shape="wide"
          items={loading ? undefined : items}
          inset={u.gutter}
          mounted
          images
          onPressItem={onPress}
        />
      </View>
    ) : null;

  return (
    <BackPage top={frame.top} bottom={frame.bottom} testID="screen-person">
      <View style={{ paddingHorizontal: u.gutter }}>{head}</View>
      {row('known', t.knownFor, knownFor)}
      {row('all', t.filmography, credits)}
    </BackPage>
  );
}
