// A competition as Sport shows it: its logo as ESPN has it, else its sport's icon; and following it.
import type { ReactElement } from 'react';
import { View } from 'react-native';
import type { League, Sport } from '@monktv/catalog';
import { platform } from '../../platform';
import { settings } from '../../state';
import { Crest, Icon, color, type IconName } from '../../ui';

export const sportIcon = (s: Sport): IconName => (s === 'soccer' ? 'sport' : s);

export function LeagueMark({ league, size }: { league: League; size: number }): ReactElement {
  if (league.logo) return <Crest uri={league.logo} size={size} />;
  // As much ink as a logo of that size.
  const drawn = Math.round(size * 0.85);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={sportIcon(league.sport)} size={drawn} color={color.bone} />
    </View>
  );
}

/** Follows a competition, or stops. */
export function toggleLeague(id: string): void {
  platform.haptic?.('select');
  const { leagues } = settings.getState();
  settings.update({ leagues: leagues.includes(id) ? leagues.filter((x) => x !== id) : [...leagues, id] });
}
