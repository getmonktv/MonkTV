// The README's UI kit example, typechecked by `pnpm check` (tests/readmes.test.ts keeps it equal to the README).
import type { ReactElement } from 'react';
import { View } from 'react-native';
import { Button, Chip, EmptyState, Mark, Text, toast, useUi } from '../src/ui';

// A screen composes the kit: no colour, size, radius, font or spacing of its own.
export function NoSources({ onAdd }: { onAdd(): void }): ReactElement {
  return (
    <EmptyState
      mood="still" // not an error: the monk sleeps, his Play red
      title="No live channels yet"
      body="Add a source with live channels to watch TV here."
      action={{ label: 'Add a source', icon: 'plus', focusKey: 'live-add', onPress: onAdd }}
    />
  );
}

export function Actions({ play, saved }: { play(): void; saved: boolean }): ReactElement {
  const u = useUi();
  return (
    <View style={{ flexDirection: 'row', gap: u.gap }}>
      <Button play label="Resume S1 E3" focusKey="title-play" onPress={play} />
      <Button
        label="Watchlist"
        icon="bookmark"
        selected={saved}
        stays
        focusKey="title-list"
        onPress={() => toast('Saved', 'success')}
      />
      <Chip label="LIVE" tone="live" />
      <Mark mood="drawing" size={u.stacked ? 24 : u.px(40)} />
      <Text variant="caption" tone="ash">
        One stream at a time.
      </Text>
    </View>
  );
}
