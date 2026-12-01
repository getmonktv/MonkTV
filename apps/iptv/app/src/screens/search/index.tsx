// Search: one field, data.search with the previous token, results grouped Live / Movies / Series with the focused section
// first, ≤ 50 each; digits match channel numbers (DESIGN §5.3). Hidden rows are left out until the PIN. Movies and series of
// the public catalogue come after them in their own groups: they open the title page.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Image, StyleSheet, Text, TextInput, View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { imageUrl } from '@monktv/meta-core';
import { setFocus } from '../../focus';
import { useServices } from '../../services';
import { usePublicAccess } from '../../content/public';
import { useHidden } from '../../data/access';
import type { MediaKind, ScreenProps, SearchResult } from '../../contracts';
import { usePress } from '../../ui/press';
import { color, ratingText, themed, useUi } from '../../ui/theme';
import { isTv } from '../../features/catalog/model';
import { fmt } from '../../lib/text';
import { useLeave } from '../../hooks/leave';
import { playChannel, useLockKey } from '../../features/library/library';
import { DEBOUNCE_MS, DEBOUNCE_TV_MS, createSearchRunner, groupResults, type ResultItem } from './model';
import { publicItems, usePublicSearch, type PublicItem } from './public';
import { strings } from './strings';
import { Pressable } from '../../ui/Pressable';
import { noOutline } from '../../ui/css';

const INPUT = 'search-input';
type Item = ResultItem | PublicItem;

const styles = themed((u) => {
  const gap = u.stacked ? 4 : u.px(8);
  return {
    ...StyleSheet.create({
      root: { flex: 1, backgroundColor: color.bg, paddingHorizontal: u.gutter, paddingTop: u.stacked ? 8 : u.px(16) },
      input: {
        ...u.type.h2, fontWeight: '400', color: color.text, backgroundColor: color.s2, minHeight: u.button, borderRadius: 999, ...noOutline,
        paddingHorizontal: u.stacked ? 20 : u.px(40), marginBottom: u.stacked ? 8 : u.px(16), marginTop: u.px(8), maxWidth: u.stacked ? '100%' : u.px(1100),
      },
      inputFocused: { boxShadow: u.ring },
      h: { ...u.type.title, color: color.text2, paddingTop: u.stacked ? 14 : u.px(20) },
      dim: { ...u.type.meta, color: color.text3 },
      hit: { flexDirection: 'row', alignItems: 'center', marginBottom: gap, paddingHorizontal: u.stacked ? 12 : u.px(24), borderRadius: u.radius.card, backgroundColor: color.s1 },
      hover: { backgroundColor: color.s3 },
      focused: { backgroundColor: color.focus },
      label: { ...u.type.title, color: color.text },
      onFocus: { color: color.onFocus },
      onFocus2: { color: color.onFocus2 },
      thumb: { borderRadius: 4, marginRight: u.stacked ? 12 : u.px(24), backgroundColor: color.s3 },
    }),
    gap,
    /** List item heights: a group title, a hit, a public movie. */
    head: u.stacked ? 44 : u.px(64), row: u.stacked ? 54 : Math.max(50, u.px(84)), tall: u.stacked ? 88 : u.px(130),
  };
});
type Styles = ReturnType<typeof styles>;

interface HitProps {
  st: Styles; height: number; label: string; sub?: string; thumb?: string; testID: string;
  onPress(): void;
  /** Focus of any kind. */
  onFocus?(): void;
  /** Remote focus: the list follows it (a click must not scroll its target away). */
  reveal(): void;
}
const Hit = memo(function Hit({ st, height, label, sub, thumb, testID, onPress, onFocus, reveal }: HitProps): ReactElement {
  const remote = useCallback(() => { onFocus?.(); reveal(); }, [onFocus, reveal]);
  const { ref, focused, hovered, hoverIn, hoverOut } = usePress({ onPress, onFocus: remote });
  const h = height - st.gap;
  const thumbH = h - 12;
  return (
    <Pressable ref={ref} testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} onHoverIn={hoverIn} onHoverOut={hoverOut}
      {...(onFocus ? { onFocus } : {})} style={[st.hit, { height: h }, hovered ? st.hover : null, focused ? st.focused : null]}>
      {thumb ? <Image source={{ uri: thumb }} style={[st.thumb, { width: Math.round(thumbH * 2 / 3), height: thumbH }]} resizeMode="cover" /> : null}
      <View style={{ flex: 1 }}>
        <Text style={[st.label, focused ? st.onFocus : null]} numberOfLines={1}>{label}</Text>
        {sub ? <Text style={[st.dim, focused ? st.onFocus2 : null]} numberOfLines={1}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
});

export function Screen({ params, nav }: ScreenProps): ReactElement {
  const services = useServices();
  const { data, playback, target, locale, marks } = services;
  const { content } = usePublicAccess(services);
  const lock = useLockKey(data);
  const s = strings[locale];
  const st = styles(useUi(target.deviceClass));
  const source = data.activeSource();
  const focusKind = useRef<MediaKind | undefined>(undefined);
  // `q`: a title page that found nothing sends its title here.
  const [text, setText] = useState(() => (typeof params?.q === 'string' ? params.q : ''));
  const [result, setResult] = useState<{ q: string; r: SearchResult | undefined }>({ q: '', r: undefined });
  // A new runner for each lock state: no token and no late answer goes from one to the next.
  const runner = useMemo(() => createSearchRunner({
    search: (q, o) => data.search(q, o),
    source,
    unlocked: lock === 'open',
    delayMs: isTv(target) ? DEBOUNCE_TV_MS : DEBOUNCE_MS,
    focus: () => focusKind.current,
    onResult: (q, r) => setResult({ q, r }),
  }), [data, source, target, lock]);
  const typed = useRef(text);
  typed.current = text;
  useEffect(() => {
    if (typed.current.trim()) runner.input(typed.current);
    return () => runner.dispose();
  }, [runner]);
  const onChange = useCallback((t: string) => { setText(t); runner.input(t); }, [runner]);

  const sectionOf = useCallback((k: MediaKind) => (source ? data.section(source, k) : undefined), [data, source]);
  const hidden: Record<MediaKind, Uint8Array | undefined> = {
    live: useHidden(data, source, sectionOf('live')).blocked,
    movie: useHidden(data, source, sectionOf('movie')).blocked,
    series: useHidden(data, source, sectionOf('series')).blocked,
  };
  // What is on screen stays while the new lock's results come, without the rows it hides.
  const items = useMemo(() => groupResults(result.r, focusKind.current, sectionOf, (k, i) => !!hidden[k]?.[i]),
    [result, sectionOf, hidden.live, hidden.movie, hidden.series]);
  // Passive effect of the commit that rendered the results: runs after that paint.
  useEffect(() => { if (result.r) marks('search:results'); }, [result, marks]);

  // After the local results, and only for the text the list shows: the list is not rebuilt, so the focus stays.
  const found = usePublicSearch(content, data, text, lock);
  const list = useMemo<readonly Item[]>(() => {
    if (!found || found.q !== result.q) return items;
    const extra = publicItems(found, (kind, m) => m.source === source && items.some((x) => x.t === 'hit' && x.kind === kind && x.idx === m.idx));
    return extra.length ? [...items, ...extra] : items;
  }, [items, found, result.q, source]);

  const leave = useLeave();
  const open = useCallback((kind: MediaKind, idx: number) => {
    if (kind === 'live') {
      if (source) void playChannel({ data, playback }, nav, leave, source, idx);
    } else nav.push('detail', { kind, idx });
  }, [data, playback, source, nav, leave]);

  const listRef = useRef<LegendListRef>(null);
  const renderItem = useCallback(({ item, index }: { item: Item; index: number }) => {
    const reveal = (): void => { void listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0.4 }); };
    if (item.t === 'h') {
      const label: Record<MediaKind, string> = { live: s.live, movie: s.movie, series: s.series };
      return <Text style={st.h} accessibilityRole="header" testID={`results-${item.kind}`}>{`${label[item.kind]} (${item.count})`}</Text>;
    }
    if (item.t === 'public-h') {
      const series = item.kind === 'series';
      return <Text style={st.h} accessibilityRole="header" testID={series ? 'results-public-series' : 'results-public'}>{series ? s.publicSeries : s.publicMovies}</Text>;
    }
    if (item.t === 'public') {
      const { card, owned } = item;
      const sub = [card.year, card.rating ? `★ ${ratingText(card.rating, locale)}` : undefined, owned ? s.inLibrary : undefined].filter(Boolean).join(' · ');
      return <Hit st={st} height={st.tall} label={card.title} testID={`public-${card.id}`} reveal={reveal} onPress={() => nav.push('title', { id: card.id, ...(card.kind === 'series' ? { kind: card.kind } : {}) })}
        {...(sub ? { sub } : {})} {...(card.poster ? { thumb: imageUrl(card.poster, 'poster', target.deviceClass) } : {})} />;
    }
    const { kind, idx } = item;
    const sec = sectionOf(kind);
    const name = sec ? sec.name(idx) : '';
    const num = kind === 'live' ? sec?.num?.[idx] : undefined;
    return <Hit st={st} height={st.row} label={num ? `${num}  ${name}` : name} testID={`hit-${kind}-${idx}`} reveal={reveal} onPress={() => open(kind, idx)}
      onFocus={() => { focusKind.current = kind; }} {...(num ? { sub: fmt(s.channel, { n: num }) } : {})} />;
  }, [sectionOf, open, s, st, locale, nav, target.deviceClass]);

  const input = useRef<TextInput>(null);
  const { ref: boxRef, focused } = useFocusableInput(input);
  return (
    <View testID="screen-search" style={st.root}>
      <View ref={boxRef as never}>
        {/* Focus of the field is also the remote's focus: OK while typing must not press something else. */}
        <TextInput ref={input} testID="search-input" value={text} onChangeText={onChange} placeholder={s.placeholder} placeholderTextColor={color.text3}
          onFocus={() => { void setFocus(INPUT); }} autoCorrect={false} autoCapitalize="none" returnKeyType="search" inputMode="search"
          style={[st.input, focused ? st.inputFocused : null]} accessibilityLabel={s.placeholder} />
      </View>
      {result.r && !items.length ? <Text style={st.dim} testID="search-empty">{s.noResults}</Text> : null}
      {list.length
        ? <LegendList ref={listRef} data={list} renderItem={renderItem} keyExtractor={itemKey}
            getFixedItemSize={(it) => (it.t === 'h' || it.t === 'public-h' ? st.head : it.t === 'public' ? st.tall : st.row)}
            estimatedItemSize={st.row} style={{ flex: 1 }} key={result.q} />
        : null}
    </View>
  );
}
/** OK on the field opens the keyboard; while typing, Left and Right move the caret. */
function useFocusableInput(input: { readonly current: TextInput | null }) {
  const onPress = useCallback(() => { input.current?.focus(); }, [input]);
  const onArrow = useCallback((d: string) => !(input.current?.isFocused() && (d === 'left' || d === 'right')), [input]);
  const { ref, focused } = usePress({ focusKey: INPUT, onPress, onArrow });
  return { ref, focused };
}
const itemKey = (it: Item) => (it.t === 'h' ? `h:${it.kind}` : it.t === 'public-h' ? `h:public:${it.kind}` : it.t === 'public' ? it.card.id : `${it.kind}:${it.idx}`);
