// Settings screen (DESIGN §5.3 "Settings / Sources"). A tab rail of sections; only the open section is mounted, so the
// screen registers a bounded number of focusables on TV. `params.section` opens a given section (e.g. from a banner).
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { ScreenProps } from '../../contracts';
import { useServices } from '../../services';
import { Button, FocusGroup, Heading, styles } from './controls';
import { AboutSection, DiagnosticsSection, EpgSection, GroupsSection, MetaSection, ParentalSection, PlayerSection } from './Sections';
import { SourcesSection } from './Sources';
import { strings } from './strings';
import type { SettingsStrings } from './strings';

export const SECTIONS = ['sources', 'epg', 'meta', 'parental', 'groups', 'player', 'diagnostics', 'about'] as const;
export type SectionId = typeof SECTIONS[number];

const titleOf = (id: SectionId, s: SettingsStrings): string => ({
  sources: s.secSources, epg: s.secEpg, meta: s.secMeta, parental: s.secParental, groups: s.secGroups, player: s.secPlayer,
  diagnostics: s.secDiagnostics, about: s.secAbout,
})[id];

export function Screen(p: ScreenProps) {
  const { locale } = useServices();
  const s = strings[locale];
  const initial = p.params && typeof p.params.section === 'string' && (SECTIONS as readonly string[]).indexOf(p.params.section) >= 0 ? p.params.section as SectionId : 'sources';
  const [section, setSection] = useState<SectionId>(initial);
  // Parental unlock lasts while Settings is open; leaving the screen locks it again.
  const [unlocked, setUnlocked] = useState(false);
  return (
    <View testID="screen-settings" style={styles.screen}>
      <Heading>{s.title}</Heading>
      <View style={{ flexDirection: 'row', flex: 1 }}>
        <FocusGroup focusKey="settings-rail" autoFocus style={{ width: 280, marginRight: 24 }} testID="settings-rail">
          {SECTIONS.map((id) => <Button key={id} role="tab" testID={`settings-tab-${id}`} selected={id === section} label={titleOf(id, s)} onPress={() => setSection(id)} />)}
        </FocusGroup>
        <ScrollView style={{ flex: 1 }} testID={`settings-section-${section}`}>
          {section === 'sources' ? <SourcesSection /> : null}
          {section === 'epg' ? <EpgSection /> : null}
          {section === 'meta' ? <MetaSection /> : null}
          {section === 'parental' ? <ParentalSection unlocked={unlocked} setUnlocked={setUnlocked} /> : null}
          {section === 'groups' ? <GroupsSection unlocked={unlocked} /> : null}
          {section === 'player' ? <PlayerSection /> : null}
          {section === 'diagnostics' ? <DiagnosticsSection /> : null}
          {section === 'about' ? <AboutSection /> : null}
        </ScrollView>
      </View>
    </View>
  );
}
