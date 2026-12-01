// The group selector: the groups of Live's rail in a panel over the guide. Focus that rests on one applies it (the guide
// behind changes, the focus stays here); OK or a click applies it at once and closes the panel.
import { memo, useCallback, useEffect, useMemo, useRef, type ReactElement } from 'react';
import { Text, View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { setFocus } from '../../focus';
import { usePress } from '../../ui/press';
import type { Ui } from '../../ui/theme';
import type { RailEntry } from '../../features/live/rail';
import type { GuideStrings } from './strings';
import { groupHeight, styles } from './styles';
import { Pressable } from '../../ui/Pressable';

export const groupKey = (id: string): string => `guide-rail-${id}`;

export function Groups(p: {
  u: Ui; t: GuideStrings; entries: readonly RailEntry[]; selected: string | undefined;
  onRest(e: RailEntry): void; onPick(e: RailEntry): void; onClose(): void;
}): ReactElement {
  const { u, t, entries, selected, onRest, onPick, onClose } = p;
  const st = styles(u);
  const list = useRef<LegendListRef | null>(null);
  const first = useRef(Math.max(0, entries.findIndex((e) => e.id === selected))).current;
  useEffect(() => {
    const e = entries[first];
    const tm = setTimeout(() => { if (e) void setFocus(groupKey(e.id)); }, 0);
    return () => clearTimeout(tm);
  }, []);
  const show = useCallback((index: number) => { void list.current?.scrollToIndex({ index, animated: false, viewPosition: 0.4 })?.catch?.(() => undefined); }, []);
  const focus = useCallback((index: number) => { show(index); onRest(entries[index]!); }, [show, onRest, entries]);
  // Up and Down go by position, so a held key never leaves the panel or skips a group that is not mounted yet.
  const arrow = useCallback((index: number, dir: string) => {
    const e = entries[index + (dir === 'down' ? 1 : dir === 'up' ? -1 : 0)];
    const to = dir === 'down' ? index + 1 : index - 1;
    if ((dir === 'up' || dir === 'down') && e) { show(to); void setFocus(groupKey(e.id)); }
    return false;
  }, [entries, show]);
  const ctx = useMemo(() => ({ u, focus, arrow, onPick }), [u, focus, arrow, onPick]);
  return (
    <>
      <Pressable testID="guide-groups-close" focusable={false} aria-hidden onPress={onClose} style={st.shade} />
      <View testID="guide-groups" style={st.panel}>
        <Text style={st.panelTitle} accessibilityRole="header">{t.groups}</Text>
        <View style={st.rows}>
          <LegendList
            ref={list}
            data={entries}
            keyExtractor={(e) => e.id}
            getFixedItemSize={() => groupHeight(u)}
            estimatedItemSize={groupHeight(u)}
            initialScrollIndex={first}
            recycleItems={false}
            extraData={selected}
            renderItem={({ item, index }) => <Group entry={item} index={index} selected={item.id === selected} ctx={ctx} />}
          />
        </View>
      </View>
    </>
  );
}

const Group = memo(function Group({ entry, index, selected, ctx }: {
  entry: RailEntry; index: number; selected: boolean;
  ctx: { u: Ui; focus(index: number): void; arrow(index: number, dir: string): boolean; onPick(e: RailEntry): void };
}): ReactElement {
  const st = styles(ctx.u);
  const press = useCallback(() => ctx.onPick(entry), [ctx, entry]);
  const { ref, focused, hovered, hoverIn, hoverOut } = usePress({
    onPress: press, focusKey: groupKey(entry.id), onFocus: () => ctx.focus(index), onArrow: (d) => ctx.arrow(index, d),
  });
  const count = entry.kind === 'relock' || (entry.kind === 'locked' && !entry.count) ? '' : String(entry.count);
  return (
    <Pressable ref={ref} testID={groupKey(entry.id)} accessibilityRole="button" accessibilityLabel={entry.label} onPress={press} onHoverIn={hoverIn} onHoverOut={hoverOut}
      style={[st.group, hovered ? st.hover : null, focused ? st.focused : null]}>
      {selected ? <View style={st.groupBar} /> : null}
      <Text style={[st.groupText, selected ? st.groupSelected : null, focused ? st.onFocus : null]} numberOfLines={1}>{entry.label}</Text>
      <Text style={[st.groupCount, focused ? st.onFocus2 : null]}>{count}</Text>
    </Pressable>
  );
});
