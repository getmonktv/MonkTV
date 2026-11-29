// Play / Resume / Start over of one movie or episode (title page and Detail).
import type { ReactElement } from 'react';
import { View } from 'react-native';
import { useServices } from '../../services';
import type { ProgressEntry } from '../../contracts';
import { shouldResume } from '../../data/item-key';
import { PillButton } from '../../ui/press';
import { pageStyles } from '../../ui/page';
import { useUi } from '../../ui/theme';
import { strings } from '../detail/strings';
import { clockOf, fmt } from '../text';

export function ResumeButtons({ progress, watched, onPlay, testPrefix }:
  { progress: ProgressEntry | undefined; watched: boolean; onPlay(fromStart: boolean): void; testPrefix: string }): ReactElement {
  const { locale, target } = useServices();
  const s = strings[locale];
  const st = pageStyles(useUi(target.deviceClass));
  if (shouldResume(progress, watched)) {
    return (
      <View style={st.row} testID={`${testPrefix}-resume-prompt`}>
        <PillButton primary label={fmt(s.resumeFrom, { t: clockOf(progress!.pos) })} onPress={() => onPlay(false)} testID={`${testPrefix}-resume`} />
        <PillButton label={s.startOver} onPress={() => onPlay(true)} testID={`${testPrefix}-start-over`} />
      </View>
    );
  }
  return <View style={st.row}><PillButton primary label={s.play} onPress={() => onPlay(false)} testID={`${testPrefix}-play`} /></View>;
}
