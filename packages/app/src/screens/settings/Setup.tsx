// The guided setup: a new device's first profile, and every profile made later, the first time it opens. It takes the
// sections' place (no menu) as a page of Settings, so adding a source is the usual kind chooser and form, pushed over it.
// Steps: the profile (name, colour), the sources (global or the profile's own), the look (theme, accent), done.
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStrings } from '../../i18n';
import { nav } from '../../nav';
import { finishSetup, profiles, useProfile, useSources } from '../../state';
import { Button, Line, ScrollPage, Text, TextField, color, surface, tint, useUi } from '../../ui';
import { pushFrom, useInitialFocus } from '../../shell/screen';
import { shellStrings } from '../../shell/strings';
import { profileName } from '../../shell/Profiles';
import { Actions } from './controls';
import { ColorSwatches } from './Profiles';
import type { SettingsStrings } from './strings';

export type SetupStep = 'profile' | 'sources' | 'look' | 'done';
const STEPS: readonly SetupStep[] = ['profile', 'sources', 'look', 'done'];

export function SetupPage({
  t,
  step,
  save,
  look,
}: {
  t: SettingsStrings;
  /** Where it was (Back from the add form comes here). */
  step: SetupStep | undefined;
  save(s: { step: SetupStep; focus?: string }): void;
  /** Settings › Appearance's lines. */
  look: ReactElement;
}): ReactElement {
  const u = useUi();
  const s = t.setup;
  const main = useStrings(shellStrings).profiles.main;
  const me = useProfile();
  const kids = !!me.kids;
  // A kids profile adds no sources.
  const steps = kids ? STEPS.filter((x) => x !== 'sources') : STEPS;
  const [at, setAt] = useState<SetupStep>(step && steps.indexOf(step) >= 0 ? step : 'profile');
  const [name, setName] = useState(me.name);
  const entries = useSources((x) => x.entries);
  const i = steps.indexOf(at);
  const go = (to: SetupStep): void => {
    if (at === 'profile') profiles.edit(me.id, { name: name.trim().slice(0, 40) });
    save({ step: to });
    setAt(to);
  };
  const next = (): void => {
    const to = steps[i + 1];
    if (to) go(to);
    else {
      finishSetup();
      nav.reset('home');
    }
  };
  useInitialFocus(at === 'profile' ? 'setup-name' : 'setup-next');
  const gap = u.stacked ? 16 : u.px(32);
  const first = me.id === profiles.getState().list[0]?.id;
  const titles: Record<SetupStep, string> = {
    profile: first ? s.welcome : s.profileTitle,
    sources: s.sourcesTitle,
    look: s.lookTitle,
    done: s.doneTitle,
  };
  const bodies: Record<SetupStep, string> = {
    profile: first ? `${s.welcomeBody} ${s.profileBody}` : s.profileBody,
    sources: s.sourcesBody,
    look: s.lookBody,
    done: s.doneBody,
  };
  const wide = !u.stacked;
  return (
    <View style={{ flex: 1 }} testID={`setup-${at}`}>
      <ScrollPage
        contentStyle={{
          alignItems: 'center',
          paddingHorizontal: u.gutter,
          paddingTop: wide ? u.px(96) : 48,
          paddingBottom: gap * 2,
        }}
      >
        <View style={{ width: '100%', maxWidth: wide ? u.px(1040) : undefined }}>
          {/* The steps: one bar each, the ones done and this one in the accent. */}
          <View
            style={{ flexDirection: 'row', marginBottom: gap }}
            accessibilityLabel={s.step.replace('{n}', String(i + 1)).replace('{of}', String(steps.length))}
          >
            {steps.map((x, j) => (
              <View
                key={x}
                style={{
                  flex: 1,
                  height: wide ? u.px(6) : 4,
                  borderRadius: 99,
                  marginRight: j < steps.length - 1 ? (wide ? u.px(12) : 8) : 0,
                  backgroundColor: j <= i ? color.accent : tint(0.15),
                }}
              />
            ))}
          </View>
          <Text variant="display" style={{ textAlign: wide ? 'center' : 'left', marginBottom: wide ? u.px(16) : 8 }}>
            {titles[at]}
          </Text>
          <Text variant="body" tone="ash" style={{ textAlign: wide ? 'center' : 'left', marginBottom: gap * 1.5 }}>
            {bodies[at]}
          </Text>
          <View
            style={{
              ...surface(),
              borderRadius: u.radius.panel,
              padding: wide ? u.px(40) : 20,
              display: at === 'done' ? 'none' : 'flex',
            }}
          >
            {at === 'profile' ? (
              <View>
                <TextField
                  label={s.name}
                  value={name}
                  onChangeText={setName}
                  placeholder={profileName(me, main)}
                  returnKeyType="go"
                  autoFocus
                  focusKey="setup-name"
                  testID="setup-name"
                  onSubmit={next}
                />
                <ColorSwatches
                  value={me.color}
                  onPick={(c) => profiles.edit(me.id, { color: c })}
                  label={t.profiles.color}
                />
              </View>
            ) : null}
            {at === 'sources' ? (
              <View>
                {entries.map((e) => (
                  <Line
                    key={e.id}
                    label={e.name}
                    note={e.owner ? t.scopePersonal.replace('{name}', profileName(me, main)) : t.scopeGlobal}
                    focusKey={`setup-source-${e.id}`}
                    testID={`setup-source-${e.id}`}
                    onPress={() => undefined}
                  />
                ))}
                <Line
                  icon="plus"
                  label={t.add}
                  focusKey="setup-add"
                  testID="setup-add"
                  onPress={() => pushFrom(save, { step: 'sources', focus: 'setup-add' }, 'settings', { page: 'add' })}
                />
              </View>
            ) : null}
            {at === 'look' ? look : null}
          </View>
          <View style={{ marginTop: gap * 1.5, alignItems: wide ? 'center' : 'stretch' }}>
            <Actions stack={u.stacked}>
              <Button
                primary
                label={at === 'done' ? s.start : at === 'sources' && !entries.length ? s.skip : s.next}
                focusKey="setup-next"
                testID="setup-next"
                onPress={next}
              />
              {i > 0 ? (
                <Button label={s.back} focusKey="setup-back" testID="setup-back" onPress={() => go(steps[i - 1]!)} />
              ) : null}
            </Actions>
          </View>
        </View>
      </ScrollPage>
    </View>
  );
}
