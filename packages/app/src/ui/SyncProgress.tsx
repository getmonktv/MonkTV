// How far a source's sync is, where the app says it is updating: a line of words over a text-coloured bar on line2, and
// the turning ring beside the source's name (docs/design.md › Syncing). Each reads the progress itself, so only it
// re-renders, at most 4 times a second.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStrings, useLang } from '../i18n';
import { useSources } from '../state';
import { Progress } from './Progress';
import { syncText, syncWords } from './syncText';
import { Mark } from './Mark';
import { tabular, font, surface, useUi } from './theme';
import { Text, type Tone } from './Text';

/** The words, and the bar under them; `fallback` until the sync says how far it is. */
export const SyncLine = memo(function SyncLine({
  id,
  fallback,
  variant = 'caption',
  tone = 'ash',
  testID,
}: {
  id: string;
  fallback: string;
  variant?: 'caption' | 'body';
  tone?: Tone;
  testID?: string;
}): ReactElement {
  const u = useUi();
  const w = useStrings(syncWords);
  const lang = useLang();
  const p = useSources((s) => (s.syncing === id ? s.progress : undefined));
  const gap = u.size(6, 10);
  return (
    <View>
      <Text variant={variant} tone={tone} numberOfLines={1} style={tabular} testID={testID}>
        {p ? syncText(p, w, lang) : fallback}
      </Text>
      <View style={{ marginTop: gap }} testID={testID ? `${testID}-bar` : undefined}>
        <Progress value={p ? p.ratio : 0} />
      </View>
    </View>
  );
});

/** The turning ring beside the name of a source that syncs. */
export function SyncRing(): ReactElement {
  return <Mark mood="drawing" size={useUi().size(16, 24)} />;
}

/** Over a screen still waiting for a sync (TV before its channels): the source's name, then its line. Nothing while no
 *  source syncs. */
export function SyncNote({ testID }: { testID?: string }): ReactElement | null {
  const u = useUi();
  const w = useStrings(syncWords);
  const id = useSources((s) => s.syncing);
  const name = useSources((s) => s.entries.find((e) => e.id === s.syncing)?.name);
  if (!id || !name) return null;
  const pad = u.size(16, 28);
  return (
    <View
      style={{
        // Opaque: it sits over a skeleton.
        ...surface(),
        borderRadius: u.radius.panel,
        padding: pad,
        width: u.stacked ? u.width - 2 * u.gutter : u.px(720),
        maxWidth: '100%',
      }}
      testID={testID}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: u.size(4, 8) }}>
        <Text variant="body" numberOfLines={1} style={[font('600'), { flexShrink: 1 }]}>
          {name}
        </Text>
        <View style={{ marginLeft: u.size(8, 12) }}>
          <SyncRing />
        </View>
      </View>
      <SyncLine id={id} fallback={w.updating} testID={testID ? `${testID}-line` : undefined} />
    </View>
  );
}
