// Onboarding (DESIGN §5.3, §5.8 cold start, §5.15): language → add a source (descriptor forms, paste-a-link, live
// detection preview, §3 outcome) → metadata (Cinemeta opt-in with its disclosure, U8: off until accepted; optional
// TMDB key) → Live. The chosen language is stored under PREF.locale and passed to the next screen as `params.locale`.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { MetaProviderEntry, ScreenProps } from '../../contracts';
import { useServices } from '../../services';
import { color, themed } from '../../ui/theme';
import { AddSource } from '../../features/settings/AddSource';
import { Button, FocusGroup, Heading, Panel, Para, Row, ScrollPage, useControls } from '../../features/settings/controls';
import { PREF, settingsBackendOf } from '../../settings/prefs';
import { MetaProviderRow, metaSummary } from '../../features/settings/MetaProvider';
import { strings as settingsStrings } from '../../features/settings/strings';
import { fmt } from '../../lib/text';
import { strings } from './strings';

type Step = 'language' | 'source' | 'meta';
type Locale = 'it' | 'en';
const LOCALES: readonly Locale[] = ['it', 'en'];

const styles = themed((u) => StyleSheet.create({
  // One column of readable width, centred on a wide screen.
  page: { width: '100%', maxWidth: u.stacked ? '100%' : u.px(1500), alignSelf: 'center', paddingHorizontal: u.gutter, paddingTop: u.stacked ? 20 : u.px(48), paddingBottom: u.stacked ? 32 : u.px(54) },
  step: { ...u.type.label, color: color.text3, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: u.stacked ? 4 : u.px(8) },
  title: { ...u.type.h1, color: color.text, marginBottom: u.stacked ? 12 : u.px(24) },
}));

function CinemetaStep(p: { entry: MetaProviderEntry; locale: Locale }) {
  const services = useServices();
  const backend = settingsBackendOf(services);
  const o = strings[p.locale], s = settingsStrings[p.locale];
  const [choice, setChoice] = useState<boolean | undefined>(() => backend.get<boolean>(PREF.metaAccepted(p.entry.id)));
  const decide = (on: boolean) => {
    setChoice(on);
    void backend.set(PREF.metaAccepted(p.entry.id), on);
    void backend.set(PREF.metaEnabled(p.entry.id), on);
  };
  return (
    <Panel testID="onboarding-cinemeta">
      <Heading>{o.cinemetaTitle}</Heading>
      <Para testID="onboarding-cinemeta-summary">{metaSummary(p.entry, s) ?? ''}</Para>
      <Para tone="dim" testID="onboarding-cinemeta-disclosure">{p.entry.id === 'cinemeta' ? s.cinemetaDisclosure : p.entry.descriptor.disclosure || ''}</Para>
      <Row>
        <Button testID="onboarding-cinemeta-accept" tone="primary" selected={choice === true} label={o.cinemetaAccept} onPress={() => decide(true)} />
        <Button testID="onboarding-cinemeta-decline" selected={choice === false} label={o.cinemetaDecline} onPress={() => decide(false)} />
      </Row>
      {choice !== undefined ? <Para tone="dim" testID="onboarding-cinemeta-state">{choice ? o.cinemetaOn : o.cinemetaOff}</Para> : null}
    </Panel>
  );
}

export function Screen(p: ScreenProps) {
  const services = useServices();
  const backend = settingsBackendOf(services);
  const [step, setStep] = useState<Step>('language');
  const [locale, setLocale] = useState<Locale>(() => backend.get<Locale>(PREF.locale) || services.locale);
  const o = strings[locale];
  const optIn = services.plugins.meta.filter((e) => e.descriptor.optIn);
  const keyed = services.plugins.meta.filter((e) => !e.descriptor.optIn && e.descriptor.needsKey);
  const finish = () => {
    void backend.set(PREF.onboarded, true);
    p.nav.replace('live', { locale });
  };
  const hasSources = services.data.sources().length > 0;

  const { u, st: controls } = useControls();
  const st = styles(u);
  const hasMeta = optIn.length > 0 || keyed.length > 0;
  const afterSource = () => (hasMeta ? setStep('meta') : finish());
  const steps: readonly Step[] = hasMeta ? ['language', 'source', 'meta'] : ['language', 'source'];
  const title = step === 'language' ? o.welcome : step === 'source' ? o.stepSource : o.stepMeta;

  return (
    <View testID="screen-onboarding" style={controls.screen}>
      {/* Keyed: every step starts at its top. */}
      <ScrollPage key={step} contentStyle={st.page}>
        <Text style={st.step} testID="onboarding-step">{fmt(o.step, { n: steps.indexOf(step) + 1, total: steps.length })}</Text>
        <Text style={st.title} accessibilityRole="header">{title}</Text>
        {step === 'language' ? (
          <FocusGroup autoFocus testID="onboarding-language">
            <Panel>
              <Para>{o.chooseLanguage}</Para>
              <Row>
                {LOCALES.map((l) => (
                  <Button key={l} testID={`onboarding-lang-${l}`} selected={l === locale} label={settingsStrings[l][`lang_${l}`]}
                    onPress={() => { setLocale(l); void backend.set(PREF.locale, l); }} />
                ))}
              </Row>
            </Panel>
            <Para tone="dim">{o.disclaimer}</Para>
            <Row><Button testID="onboarding-continue" tone="primary" label={o.continue} onPress={() => setStep('source')} /></Row>
          </FocusGroup>
        ) : null}
        {step === 'source' ? (
          <View testID="onboarding-source">
            <AddSource autoFocus locale={locale} onDone={afterSource} />
            {hasSources ? <Row><Button testID="onboarding-skip-source" label={o.skip} onPress={afterSource} /></Row> : null}
          </View>
        ) : null}
        {step === 'meta' ? (
          <FocusGroup autoFocus testID="onboarding-meta">
            <Para tone="dim">{settingsStrings[locale].metaIntro}</Para>
            {optIn.map((e) => <CinemetaStep key={e.id} entry={e} locale={locale} />)}
            {keyed.map((e) => <MetaProviderRow key={e.id} entry={e} locale={locale} />)}
            {keyed.length ? <Para tone="dim">{o.tmdbHint}</Para> : null}
            <Row><Button testID="onboarding-finish" tone="primary" label={o.finish} onPress={finish} /></Row>
          </FocusGroup>
        ) : null}
      </ScrollPage>
    </View>
  );
}
