// Settings screen (DESIGN §5.3 "Settings / Sources"; look: design A). A list of sections, in groups; only the open section
// is mounted, so the screen registers a bounded number of focusables on TV. `params.section` opens a given section (e.g.
// from a banner).
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ScreenProps } from '../../contracts';
import { useServices } from '../../services';
import { color, themed } from '../../ui/theme';
import { FocusGroup, ScrollPage, SectionTab, useControls } from '../../features/settings/controls';
import { AddonsSection } from './Addons';
import { AboutSection } from './sections/About';
import { DiagnosticsSection } from './sections/Diagnostics';
import { EpgSection } from './sections/Epg';
import { GroupsSection } from './sections/Groups';
import { MetaSection } from './sections/Meta';
import { ParentalSection } from './sections/Parental';
import { PlayerSection } from './sections/Player';
import { SourcesSection } from './Sources';
import { strings } from '../../features/settings/strings';
import type { SettingsStrings } from '../../features/settings/strings';

const MENU = [
  { title: 'navLibrary', sections: ['sources', 'addons', 'groups', 'epg', 'meta'] },
  { title: 'navViewing', sections: ['player', 'parental'] },
  { title: 'navApp', sections: ['diagnostics', 'about'] },
] as const;
export type SectionId = typeof MENU[number]['sections'][number];
export const SECTIONS: readonly SectionId[] = ([] as SectionId[]).concat(...MENU.map((m) => m.sections));

const titleOf = (id: SectionId, s: SettingsStrings): string => ({
  sources: s.secSources, addons: s.secAddons, epg: s.secEpg, meta: s.secMeta, parental: s.secParental, groups: s.secGroups, player: s.secPlayer,
  diagnostics: s.secDiagnostics, about: s.secAbout,
})[id];

const styles = themed((u) => StyleSheet.create({
  body: { flex: 1, flexDirection: u.stacked ? 'column' : 'row', minHeight: 0, paddingLeft: u.stacked ? 0 : u.gutter },
  side: { width: u.px(400), marginRight: u.px(56) },
  title: { ...u.type.h1, color: color.text, ...(u.stacked ? { paddingHorizontal: u.gutter, marginBottom: 4 } : { marginTop: u.px(8), marginBottom: u.px(8) }) },
  group: { ...u.type.label, color: color.text3, marginTop: u.px(20), marginBottom: u.px(6), paddingLeft: u.px(26), textTransform: 'uppercase', letterSpacing: 0.5 },
  strip: { flexGrow: 0, flexShrink: 0 },
  // Room for the focus ring and scale: the page clips its content.
  page: { paddingTop: u.stacked ? 12 : u.px(20), paddingBottom: u.stacked ? 32 : u.px(54), paddingLeft: u.stacked ? u.gutter : u.px(20), paddingRight: u.stacked ? u.gutter : u.gutter, maxWidth: u.stacked ? '100%' : u.px(1340) },
  section: { ...u.type.h2, color: color.text, marginBottom: u.stacked ? 12 : u.px(24) },
}));

export function Screen(p: ScreenProps) {
  const { locale } = useServices();
  const { u, st: controls } = useControls();
  const st = styles(u);
  const s = strings[locale];
  const asked = SECTIONS.find((id) => id === p.params?.section);
  const [section, setSection] = useState<SectionId>(asked ?? 'sources');
  // Parental unlock lasts while Settings is open; leaving the screen locks it again.
  const [unlocked, setUnlocked] = useState(false);
  const tab = (id: SectionId) => <SectionTab key={id} testID={`settings-tab-${id}`} selected={id === section} label={titleOf(id, s)} onPress={() => setSection(id)} />;
  return (
    <View testID="screen-settings" style={controls.screen}>
      {u.stacked ? <Text accessibilityRole="header" style={st.title}>{s.title}</Text> : null}
      <View style={st.body}>
        {u.stacked
          ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.strip} contentContainerStyle={{ paddingHorizontal: u.gutter }}>
              <FocusGroup focusKey="settings-rail" autoFocus style={{ flexDirection: 'row' }} testID="settings-rail">{SECTIONS.map(tab)}</FocusGroup>
            </ScrollView>
          : <FocusGroup focusKey="settings-rail" autoFocus style={st.side} testID="settings-rail">
              <Text accessibilityRole="header" style={st.title}>{s.title}</Text>
              {MENU.map((m) => (
                <View key={m.title}>
                  <Text style={st.group}>{s[m.title]}</Text>
                  {m.sections.map(tab)}
                </View>
              ))}
            </FocusGroup>}
        {/* Keyed: every section starts at its top. */}
        <ScrollPage key={section} testID={`settings-section-${section}`} contentStyle={st.page}>
          <Text accessibilityRole="header" style={st.section}>{titleOf(section, s)}</Text>
          {section === 'sources' ? <SourcesSection /> : null}
          {section === 'addons' ? <AddonsSection unlocked={unlocked} /> : null}
          {section === 'epg' ? <EpgSection /> : null}
          {section === 'meta' ? <MetaSection /> : null}
          {section === 'parental' ? <ParentalSection unlocked={unlocked} setUnlocked={setUnlocked} /> : null}
          {section === 'groups' ? <GroupsSection unlocked={unlocked} /> : null}
          {section === 'player' ? <PlayerSection /> : null}
          {section === 'diagnostics' ? <DiagnosticsSection /> : null}
          {section === 'about' ? <AboutSection /> : null}
        </ScrollPage>
      </View>
    </View>
  );
}
