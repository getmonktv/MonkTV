// Movies: category rail + poster grid over reps(cat) with provider/added/name/rating sorts (DESIGN §5.3, §4.5).
import type { ReactElement } from 'react';
import { useServices } from '../../services';
import type { ScreenProps } from '../../contracts';
import { CatalogScreen } from '../../features/catalog/catalog';
import { strings } from '../../features/catalog/strings';

export function Screen(p: ScreenProps): ReactElement {
  const s = strings[useServices().locale];
  return <CatalogScreen {...p} kind="movie" strings={s} title={s.title} />;
}
