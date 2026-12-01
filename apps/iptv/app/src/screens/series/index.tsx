// Series: the same rail + grid as Movies over the series section; OK opens the detail screen with seasons and episodes
// (DESIGN §5.3). Series rows are not version-grouped, so reps(cat) = members(cat).
import type { ReactElement } from 'react';
import { useServices } from '../../services';
import type { ScreenProps } from '../../contracts';
import { CatalogScreen } from '../../features/catalog/catalog';
import { strings } from './strings';

export function Screen(p: ScreenProps): ReactElement {
  const s = strings[useServices().locale];
  return <CatalogScreen {...p} kind="series" strings={s} title={s.title} />;
}
