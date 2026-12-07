// The guided setup: a new device's first profile, and every profile made later, the first time it opens. It takes the
// sections' place (no menu) as a page of Settings, so adding a source is the usual kind chooser and form, pushed over it.
// Steps (the profile itself is made in "Who's watching?", as ARVIO): the sources (global or the profile's own), done.
// It asks nothing about the look: Settings › Appearance has it (docs/decisions.md). The monk is Still over the
// sources and wakes, wiped in, at Done. Back (the remote's, Android's, the ‹ on touch) goes to the step before, and from the
// first to "Who's watching?".
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStrings } from '../../i18n';
import { nav, useBack } from '../../nav';
import { finishSetup, profiles, useProfile, useSources } from '../../state';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton, Button, Line, Mark, ScrollPage, Text, color, surface, useChrome, useUi } from '../../ui';
import { pushFrom, useInitialFocus } from '../../shell/screen';
import { shellStrings } from '../../shell/strings';
import { profileName } from '../../shell/Profiles';
import { Actions } from './controls';
import type { SettingsStrings } from './strings';

export type SetupStep = 'sources' | 'done';
const STEPS: readonly SetupStep[] = ['sources', 'done'];

export function SetupPage({
  t,
  step,
  save,
}: {
  t: SettingsStrings;
  /** Where it was (Back from the add form comes here). */
  step: SetupStep | undefined;
  save(s: { step: SetupStep; focus?: string }): void;
}): ReactElement {
  const u = useUi();
  const s = t.setup;
  const main = useStrings(shellStrings).profiles.main;
  const me = useProfile();
  const kids = !!me.kids;
  // A kids profile adds no sources.
  const steps = kids ? STEPS.filter((x) => x !== 'sources') : STEPS;
  const [at, setAt] = useState<SetupStep>(step && steps.indexOf(step) >= 0 ? step : steps[0]!);
  const entries = useSources((x) => x.entries);
  const i = steps.indexOf(at);
  const go = (to: SetupStep): void => {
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
  const back = (): void => {
    if (i > 0) go(steps[i - 1]!);
    else profiles.pick('start');
  };
  useBack(() => back());
  useInitialFocus('setup-next');
  const insets = useSafeAreaInsets();
  const c = useChrome();
  const gap = u.stacked ? 16 : u.px(32);
  const wide = !u.stacked;
  const column = { width: '100%' as const, maxWidth: wide ? u.px(1040) : undefined };
  // The steps: one bar each, the ones done and this one in the text colour.
  const bars = (
    <View
      style={{ flex: 1, flexDirection: 'row' }}
      accessibilityLabel={s.step.replace('{n}', String(i + 1)).replace('{of}', String(steps.length))}
      testID="setup-steps"
    >
      {steps.map((x, j) => (
        <View
          key={x}
          style={{
            flex: 1,
            height: wide ? u.px(6) : 4,
            borderRadius: 99,
            marginRight: j < steps.length - 1 ? (wide ? u.px(12) : 8) : 0,
            backgroundColor: j <= i ? color.bone : color.line2,
          }}
        />
      ))}
    </View>
  );
  // As a page's header (Header): the way back on touch (a TV has its remote's Back) and the step bars on a line of
  // their own below it; it stays while a long list of sources scrolls under it.
  const top = (
    <View style={{ alignItems: 'center', paddingHorizontal: u.gutter, paddingTop: insets.top }}>
      <View
        style={[
          column,
          {
            flexDirection: 'row',
            alignItems: 'center',
            height: u.tv ? u.px(120) : u.stacked ? (c.idiom === 'material' ? 64 : 56) : u.px(96),
          },
        ]}
      >
        {u.tv ? bars : <BackButton onPress={back} testID="setup-back" />}
      </View>
      {/* On touch the bars get a line of their own under the ‹, never beside it: iOS's glass ‹ draws wider than its
          box (seen on an iPhone covering the bars' start). */}
      {u.tv ? null : <View style={[column, { paddingBottom: gap / 2 }]}>{bars}</View>}
    </View>
  );
  return (
    <View style={{ flex: 1 }} testID={`setup-${at}`}>
      {top}
      {/* One page per step: each starts at its top, and keeps its place when a theme switch remounts it. */}
      <ScrollPage
        key={at}
        keep={at}
        contentStyle={{
          alignItems: 'center',
          paddingHorizontal: u.gutter,
          paddingTop: wide ? u.px(48) : gap,
          paddingBottom: gap * 2 + insets.bottom,
        }}
      >
        <View style={column}>
          <View style={{ alignItems: wide ? 'center' : 'flex-start', marginBottom: gap }} testID="setup-mark">
            {at === 'done' ? (
              <Mark mood="awake" size={wide ? u.px(160) : 96} wipe />
            ) : (
              <Mark mood="still" size={wide ? u.px(120) : 72} />
            )}
          </View>
          <Text variant="display" style={{ textAlign: wide ? 'center' : 'left', marginBottom: wide ? u.px(16) : 8 }}>
            {s[`${at}Title`]}
          </Text>
          <Text variant="body" tone="ash" style={{ textAlign: wide ? 'center' : 'left', marginBottom: gap * 1.5 }}>
            {s[`${at}Body`]}
          </Text>
          <View
            style={{
              ...surface(),
              borderRadius: u.radius.panel,
              padding: wide ? u.px(40) : 20,
              display: at === 'done' ? 'none' : 'flex',
            }}
          >
            {at === 'sources' ? (
              <View>
                {entries.map((e) => (
                  <Line
                    key={e.id}
                    label={e.name}
                    value={e.owner ? t.scopePersonal.replace('{name}', profileName(me, main)) : t.scopeGlobal}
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
            </Actions>
          </View>
        </View>
      </ScrollPage>
    </View>
  );
}
