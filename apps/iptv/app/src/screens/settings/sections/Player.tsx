// Settings > Player: languages and previews.
import { Choice, FocusGroup, Toggle } from '../../../features/settings/controls';
import { strings } from '../../../features/settings/strings';
import { useServices } from '../../../services';
import { useLocal } from '../../../settings/hooks';
import { PREF, settingsBackendOf } from '../../../settings/prefs';

const LANGS = ['auto', 'it', 'en', 'de', 'fr', 'es'] as const;

export function PlayerSection() {
  const services = useServices();
  const s = strings[services.locale];
  const backend = settingsBackendOf(services);
  const [previews, setPreviews] = useLocal<boolean>(backend, PREF.previews, false);
  const [audio, setAudio] = useLocal<string>(backend, PREF.audioLang, 'auto');
  const [sub, setSub] = useLocal<string>(backend, PREF.subLang, 'off');
  const lang = (v: string) => (v === 'auto' ? s.auto : v === 'off' ? s.off : (s as Record<string, string>)[`lang_${v}`] || v);
  return (
    <FocusGroup testID="settings-player">
      <Toggle testID="player-previews" label={s.previews} value={previews} onText={s.on} offText={s.off} onChange={setPreviews} />
      <Choice testID="player-audio" label={s.audioLang} value={audio} options={LANGS} display={lang} onChange={setAudio} />
      <Choice testID="player-sub" label={s.subLang} value={sub} options={['off', ...LANGS]} display={lang} onChange={setSub} />
    </FocusGroup>
  );
}
