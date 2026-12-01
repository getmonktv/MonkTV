// Settings > Metadata: metadata providers and public lists.
import type { ListSourceEntry } from '../../../contracts';
import { MetaProviderRow } from '../../../features/settings/MetaProvider';
import { FocusGroup, Heading, Panel, Para, Toggle } from '../../../features/settings/controls';
import { strings } from '../../../features/settings/strings';
import { fmt } from '../../../lib/text';
import { useServices } from '../../../services';
import { useLocal } from '../../../settings/hooks';
import { PREF, settingsBackendOf } from '../../../settings/prefs';

/** A list service (MDBList): on from the start, as the rows it fills need no choice of their own. */
function ListSourceRow({ entry }: { entry: ListSourceEntry }) {
  const services = useServices();
  const s = strings[services.locale];
  const [enabled, setEnabled] = useLocal<boolean>(settingsBackendOf(services), PREF.metaEnabled(entry.id), true);
  return (
    <Panel testID={`lists-${entry.id}`}>
      <Heading>{entry.label}</Heading>
      <Para>{s.listsSummary}</Para>
      <Para tone="dim" testID={`lists-${entry.id}-disclosure`}>{s.listsDisclosure}</Para>
      <Toggle testID={`lists-${entry.id}-enabled`} label={fmt(s.metaEnable, { label: entry.label })} value={enabled} onText={s.on} offText={s.off} onChange={setEnabled} />
    </Panel>
  );
}

export function MetaSection() {
  const { plugins, locale } = useServices();
  const s = strings[locale];
  return (
    <FocusGroup testID="settings-meta">
      {plugins.meta.length ? <Para tone="dim">{s.metaIntro}</Para> : null}
      {plugins.meta.length ? plugins.meta.map((e) => <MetaProviderRow key={e.id} entry={e} />) : <Para tone="dim">{s.metaNone}</Para>}
      {(plugins.lists ?? []).map((e) => <ListSourceRow key={e.id} entry={e} />)}
    </FocusGroup>
  );
}
