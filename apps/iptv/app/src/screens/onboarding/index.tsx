// Onboarding (DESIGN §5.3, §5.8 cold start, §5.15): language → add a source (descriptor forms, paste-a-link, live
// detection preview, §3 outcome) → metadata (Cinemeta opt-in with its disclosure, U8: off until accepted; optional
// TMDB key) → Live. The chosen language is stored under PREF.locale and passed to the next screen as `params.locale`.
import { useState } from 'react';
import { View } from 'react-native';
import type { MetaProviderEntry, ScreenProps } from '../../contracts';
import { useServices } from '../../services';
import { AddSource } from '../settings/AddSource';
import { Button, FocusGroup, Heading, Para, styles } from '../settings/controls';
import { PREF, settingsBackendOf } from '../settings/prefs';
import { MetaProviderRow } from '../settings/Sections';
import { strings as settingsStrings } from '../settings/strings';
import { strings } from './strings';

type Step = 'language' | 'source' | 'meta';
type Locale = 'it' | 'en';
const LOCALES: readonly Locale[] = ['it', 'en'];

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
    <View style={styles.panel} testID="onboarding-cinemeta">
      <Heading>{o.cinemetaTitle}</Heading>
      <Para tone="dim" testID="onboarding-cinemeta-disclosure">{p.entry.id === 'cinemeta' ? s.cinemetaDisclosure : p.entry.descriptor.disclosure || ''}</Para>
      <View style={styles.row}>
        <Button testID="onboarding-cinemeta-accept" tone="primary" selected={choice === true} label={o.cinemetaAccept} onPress={() => decide(true)} />
        <Button testID="onboarding-cinemeta-decline" selected={choice === false} label={o.cinemetaDecline} onPress={() => decide(false)} />
      </View>
      {choice !== undefined ? <Para tone="dim" testID="onboarding-cinemeta-state">{choice ? o.cinemetaOn : o.cinemetaOff}</Para> : null}
    </View>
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

  return (
    <View testID="screen-onboarding" style={styles.screen}>
      {step === 'language' ? (
        <FocusGroup autoFocus testID="onboarding-language">
          <Heading>{o.welcome}</Heading>
          <Para>{o.chooseLanguage}</Para>
          <View style={styles.row}>
            {LOCALES.map((l) => (
              <Button key={l} testID={`onboarding-lang-${l}`} selected={l === locale} label={settingsStrings[l][`lang_${l}`]}
                onPress={() => { setLocale(l); void backend.set(PREF.locale, l); }} />
            ))}
          </View>
          <Para tone="dim">{o.disclaimer}</Para>
          <View style={styles.row}><Button testID="onboarding-continue" tone="primary" label={o.continue} onPress={() => setStep('source')} /></View>
        </FocusGroup>
      ) : null}
      {step === 'source' ? (
        <View testID="onboarding-source">
          <Heading>{o.stepSource}</Heading>
          <AddSource autoFocus locale={locale} onDone={() => (optIn.length || keyed.length ? setStep('meta') : finish())} />
          {hasSources ? <View style={styles.row}><Button testID="onboarding-skip-source" label={o.skip} onPress={() => (optIn.length || keyed.length ? setStep('meta') : finish())} /></View> : null}
        </View>
      ) : null}
      {step === 'meta' ? (
        <FocusGroup autoFocus testID="onboarding-meta">
          <Heading>{o.stepMeta}</Heading>
          {optIn.map((e) => <CinemetaStep key={e.id} entry={e} locale={locale} />)}
          {keyed.length ? <Para tone="dim">{o.tmdbHint}</Para> : null}
          {keyed.map((e) => <MetaProviderRow key={e.id} entry={e} locale={locale} />)}
          <View style={styles.row}><Button testID="onboarding-finish" tone="primary" label={o.finish} onPress={finish} /></View>
        </FocusGroup>
      ) : null}
    </View>
  );
}
