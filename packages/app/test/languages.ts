// Before each test file: every language read, as the app reads the one it shows.
import { LANGS, loadLang, type Lang } from '../src/i18n/dict';

await Promise.all((Object.keys(LANGS) as Lang[]).map(loadLang));
