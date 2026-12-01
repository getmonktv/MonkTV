// Settings > About.
import { attributionOf, disclosureOf } from '../../../features/settings/MetaProvider';
import { FocusGroup, Heading, Panel, Para } from '../../../features/settings/controls';
import { strings } from '../../../features/settings/strings';
import { useServices } from '../../../services';

export function AboutSection() {
  const { plugins, locale } = useServices();
  const s = strings[locale];
  return (
    <FocusGroup testID="settings-about">
      {plugins.meta.map((e) => {
        const a = attributionOf(e, s), dis = disclosureOf(e, s);
        return (a || dis) ? (
          <Panel key={e.id}>
            <Heading>{e.descriptor.label}</Heading>
            {a ? <Para testID={`about-${e.id}-attribution`}>{a}</Para> : null}
            {dis ? <Para tone="dim">{dis}</Para> : null}
          </Panel>
        ) : null;
      })}
    </FocusGroup>
  );
}
