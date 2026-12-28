// Every text of the app by the screen or part it belongs to: what each language's file (langs/) translates.
import type { shellStrings as shell } from '../shell/strings';
import type { strings as card } from '../shell/CardMenu';
import type { strings as listMenu } from '../shell/lists';
import type { downloadStrings as downloads } from '../shell/downloads';
import type { strings as phone } from '../ui/PhoneInput';
import type { noteStrings as poster } from '../ui/Poster';
import type { SEASONS as seasons } from '../ui/Facts';
import type { syncWords as sync } from '../ui/syncText';
import type { strings as home } from '../screens/home/strings';
import type { strings as title } from '../screens/title/strings';
import type { strings as person } from '../screens/person/strings';
import type { strings as library } from '../screens/library/strings';
import type { strings as tv } from '../screens/tv/strings';
import type { strings as browse } from '../screens/browse/strings';
import type { strings as search } from '../screens/search/strings';
import type { strings as service } from '../screens/service/strings';
import type { strings as live } from '../live/strings';
import type { strings as sports } from '../screens/sports/strings';
import type { strings as player } from '../screens/player/strings';
import type { playStrings as play } from '../play/strings';
import type { strings as settings } from '../screens/settings/strings';
import type { NAMES as rows } from './rows';
import type { NAMES as genres } from './genres';
import type { units } from './index';

type Of<D> = D extends { readonly en: infer T } ? T : never;

export interface Words {
  shell: Of<typeof shell>;
  card: Of<typeof card>;
  listMenu: Of<typeof listMenu>;
  downloads: Of<typeof downloads>;
  phone: Of<typeof phone>;
  poster: Of<typeof poster>;
  seasons: Of<typeof seasons>;
  sync: Of<typeof sync>;
  home: Of<typeof home>;
  title: Of<typeof title>;
  person: Of<typeof person>;
  library: Of<typeof library>;
  tv: Of<typeof tv>;
  browse: Of<typeof browse>;
  search: Of<typeof search>;
  service: Of<typeof service>;
  live: Of<typeof live>;
  sports: Of<typeof sports>;
  player: Of<typeof player>;
  play: Of<typeof play>;
  settings: Of<typeof settings>;
  rows: Of<typeof rows>;
  genres: Of<typeof genres>;
  units: Of<typeof units>;
}
