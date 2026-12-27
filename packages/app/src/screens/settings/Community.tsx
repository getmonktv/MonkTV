// The add-ons the Stremio community lists, to pick one from: its name, what it is about and what it gives. Picking one
// opens the add-on form with its link filled; Add stays the user's. One request, kept for the session.
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { communityAddons, foldText, type CommunityAddon } from '@monktv/sources';
import { useStrings } from '../../i18n';
import { nav } from '../../nav';
import { EmptyState, Group, Line, Pulse, Skel, Text, TextField, setFocus, useUi } from '../../ui';
import { useInitialFocus } from '../../shell/screen';
import { Page } from './controls';
import { strings } from './strings';

/** Lines shown at most: the search narrows the rest. */
const SHOWN = 60;

export function CommunityPage(): ReactElement {
  const t = useStrings(strings);
  const u = useUi();
  const [list, setList] = useState<CommunityAddon[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const ctl = new AbortController();
    setFailed(false);
    communityAddons(ctl.signal).then(setList, () => {
      if (!ctl.signal.aborted) setFailed(true);
    });
    return () => ctl.abort();
  }, [tries]);
  useInitialFocus('community-search');
  // Every word typed, in its name or what it says of itself.
  const shown = useMemo(() => {
    const words = foldText(query).split(' ').filter(Boolean);
    const all = (list ?? []).filter((a) => {
      const hay = foldText(`${a.name} ${a.description ?? ''}`);
      return words.every((w) => hay.indexOf(w) >= 0);
    });
    return all.slice(0, SHOWN);
  }, [list, query]);
  const gap = u.size(12, 24);
  return (
    <Page header={{ title: t.community, close: true }} testID="settings-community">
      <TextField
        label={t.communitySearch}
        value={query}
        onChangeText={setQuery}
        focusKey="community-search"
        testID="community-search"
      />
      <Text variant="caption" tone="ash" style={{ marginBottom: gap }}>
        {t.communityNote}
      </Text>
      {failed ? (
        <EmptyState
          icon="addon"
          title={t.communityFailed}
          action={{
            label: t.retry,
            focusKey: 'community-retry',
            testID: 'community-retry',
            onPress: () => {
              // The button goes: the remote waits on the search.
              void setFocus('community-search');
              setTries((n) => n + 1);
            },
          }}
          inline
          small
          testID="community-error"
        />
      ) : !list ? (
        <Pulse testID="community-loading">
          {[0, 1, 2].map((i) => (
            <Skel key={i} w="100%" h={u.size(64, 104)} r={u.radius.panel} style={{ marginBottom: u.size(8, 12) }} />
          ))}
        </Pulse>
      ) : shown.length ? (
        <Group>
          {shown.map((a, i) => (
            <Line
              key={a.url}
              label={a.name}
              note={a.description}
              noteLines={2}
              value={a.setup ? t.tags.setup : undefined}
              chevron
              focusKey={`community-${i}`}
              testID={`community-${i}`}
              onPress={() => nav.push('settings', { page: 'add', kind: 'stremio', url: a.url })}
            />
          ))}
        </Group>
      ) : (
        <View>
          <EmptyState icon="addon" title={t.communityNone} inline small />
        </View>
      )}
    </Page>
  );
}
