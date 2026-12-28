// The README's UI kit example, typechecked by `pnpm check` (tests/readmes.test.ts keeps it equal to the README).
import type { ReactElement } from 'react';
import { Actions, Button, Chip, EmptyState, Group, Line, Mark, Text, toast, useUi } from '../src/ui';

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

// A row of buttons: `Actions` spaces them with margins (the TV builds' Chromium 68 has no flex gap).
export function TitleActions({ play, saved }: { play(): void; saved: boolean }): ReactElement {
  const u = useUi();
  return (
    <Actions>
      <Button play label="Resume S1 E3" focusKey="title-play" onPress={play} />
      <Button
        label={saved ? 'Saved' : 'Save'}
        icon="bookmark"
        selected={saved}
        stays
        focusKey="title-list"
        onPress={() => toast('Saved', 'success')}
      />
      <Chip label="LIVE" tone="live" />
      <Mark mood="drawing" size={u.size(24, 40)} />
      <Text variant="caption" tone="ash">
        One stream at a time.
      </Text>
    </Actions>
  );
}

// A Settings section: its rows in one block, a hairline between them (a row left out is no row).
export function Playback({ trailers, toggle }: { trailers: boolean; toggle(id: string): void }): ReactElement {
  return (
    <Group>
      <Line label="Next episode automatically" checked focusKey="autoplay" onPress={() => toggle('autoplay')} />
      <Line label="Skip intros automatically" checked={false} focusKey="skip" onPress={() => toggle('skip')} />
      {trailers ? (
        <Line label="Automatic trailers" checked focusKey="trailers" onPress={() => toggle('trailers')} />
      ) : null}
    </Group>
  );
}
