// Search: one field, data.search with the previous token, results grouped Live / Movies / Series with the focused section
// first, ≤ 50 each; digits match channel numbers and adult/locked rows are excluded by the store (DESIGN §5.3).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { LegendList } from '@legendapp/list/react-native';
import { useServices } from '../../services';
import type { MediaKind, ScreenProps, SearchResult } from '../../contracts';
import { colors } from '../movies/grid';
import { isTv } from '../movies/model';
import { fmt } from '../detail/strings';
import { FocusButton } from '../detail/ui';
import { useStartPlay } from '../start-play';
import { DEBOUNCE_MS, DEBOUNCE_TV_MS, createSearchRunner, groupResults, type ResultItem } from './model';
import { strings } from './strings';

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, padding: 24 },
  input: { color: colors.text, backgroundColor: colors.panel, fontSize: 20, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 6, marginBottom: 12 },
  h: { color: colors.text, fontSize: 18, fontWeight: '600', paddingTop: 10 },
  dim: { color: colors.dim, fontSize: 14 },
});
const H_SIZE = 40, HIT_SIZE = 56;

export function Screen({ nav }: ScreenProps): ReactElement {
  const { data, playback, target, locale, marks } = useServices();
  const s = strings[locale];
  const source = data.activeSource();
  const focusKind = useRef<MediaKind | undefined>(undefined);
  const [text, setText] = useState('');
  const [result, setResult] = useState<{ q: string; r: SearchResult | undefined }>({ q: '', r: undefined });
  const runner = useMemo(() => createSearchRunner({
    search: (q, o) => data.search(q, o),
    source,
    delayMs: isTv(target) ? DEBOUNCE_TV_MS : DEBOUNCE_MS,
    focus: () => focusKind.current,
    onResult: (q, r) => setResult({ q, r }),
  }), [data, source, target]);
  useEffect(() => () => runner.dispose(), [runner]);
  const onChange = useCallback((t: string) => { setText(t); runner.input(t); }, [runner]);

  const sectionOf = useCallback((k: MediaKind) => (source ? data.section(source, k) : undefined), [data, source]);
  const items = useMemo(() => groupResults(result.r, focusKind.current, sectionOf), [result, sectionOf]);
  // Passive effect of the commit that rendered the results: runs after that paint.
  useEffect(() => { if (result.r) marks('search:results'); }, [result, marks]);

  const startPlay = useStartPlay(playback);
  const open = useCallback((kind: MediaKind, idx: number) => {
    if (kind === 'live') {
      if (!source) return;
      void startPlay(async (r) => {
        const row = await data.row(source, 'live', idx);
        if (!r.current()) return;
        await r.play({ ref: row.ref, row, idx });
        if (!r.current()) return;
        r.finish();
        nav.push('player');
      });
    } else nav.push('detail', { kind, idx });
  }, [data, source, nav, startPlay]);

  const label: Record<MediaKind, string> = { live: s.live, movie: s.movie, series: s.series };
  const renderItem = useCallback(({ item }: { item: ResultItem }) => {
    if (item.t === 'h') return <Text style={st.h} accessibilityRole="header" testID={`results-${item.kind}`}>{`${label[item.kind]} (${item.count})`}</Text>;
    const sec = sectionOf(item.kind);
    const name = sec ? sec.name(item.idx) : '';
    const num = item.kind === 'live' ? sec?.num?.[item.idx] : undefined;
    return (
      <FocusButton label={num ? `${num}  ${name}` : name} onPress={() => open(item.kind, item.idx)} onFocus={() => { focusKind.current = item.kind; }}
        testID={`hit-${item.kind}-${item.idx}`}>
        {num ? <Text style={st.dim}>{fmt(s.channel, { n: num })}</Text> : null}
      </FocusButton>
    );
  }, [sectionOf, open, s, label]);

  return (
    <View testID="screen-search" style={st.root}>
      <TextInput testID="search-input" value={text} onChangeText={onChange} placeholder={s.placeholder} placeholderTextColor={colors.dim}
        autoCorrect={false} autoCapitalize="none" returnKeyType="search" inputMode="search" style={st.input} accessibilityLabel={s.placeholder} />
      {result.r && !items.length ? <Text style={st.dim} testID="search-empty">{s.noResults}</Text> : null}
      {items.length
        ? <LegendList data={items} renderItem={renderItem} keyExtractor={itemKey} getFixedItemSize={(it) => (it.t === 'h' ? H_SIZE : HIT_SIZE)}
            estimatedItemSize={HIT_SIZE} style={{ flex: 1 }} key={result.q} />
        : null}
    </View>
  );
}
const itemKey = (it: ResultItem) => (it.t === 'h' ? `h:${it.kind}` : `${it.kind}:${it.idx}`);
