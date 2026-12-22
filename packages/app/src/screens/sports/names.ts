// What ESPN writes and people say otherwise: teams ("Inter Milan" is Inter; Barcelona is Barcellona in Italian) and
// Grands Prix, whose names carry their sponsor ("Etihad Airways Abu Dhabi Grand Prix").
import type { Side } from '@monktv/catalog';
import type { Lang } from '../../i18n';

/** By ESPN's full name, where its short one is not what people say. */
const TEAMS: Readonly<Record<string, string>> = {
  Internazionale: 'Inter',
  'Crystal Palace': 'Crystal Palace',
  'Nottingham Forest': 'Nottingham Forest',
  'Tottenham Hotspur': 'Tottenham',
  Middlesbrough: 'Middlesbrough',
  'Istanbul Basaksehir': 'Basaksehir',
  'F.C. København': 'Copenhagen',
  'Sparta Prague': 'Sparta Prague',
  'Dundee United': 'Dundee United',
  'Slovan Bratislava': 'Slovan Bratislava',
  'Northern Ireland': 'Northern Ireland',
  'Republic of Ireland': 'Ireland',
  'Bosnia-Herzegovina': 'Bosnia',
};
export const TEAMS_IT: Readonly<Record<string, string>> = {
  'Bayern Munich': 'Bayern Monaco',
  Barcelona: 'Barcellona',
  Sevilla: 'Siviglia',
  'RB Leipzig': 'Lipsia',
  'VfB Stuttgart': 'Stoccarda',
  'FC Cologne': 'Colonia',
  'Hamburg SV': 'Amburgo',
  'SC Freiburg': 'Friburgo',
  Marseille: 'Marsiglia',
  Lyon: 'Lione',
  Nice: 'Nizza',
  'F.C. København': 'Copenaghen',
  'Sparta Prague': 'Sparta Praga',
  'Red Star Belgrade': 'Stella Rossa',
  Italy: 'Italia',
  Germany: 'Germania',
  France: 'Francia',
  Spain: 'Spagna',
  England: 'Inghilterra',
  Netherlands: 'Olanda',
  Portugal: 'Portogallo',
  Belgium: 'Belgio',
  Croatia: 'Croazia',
  Switzerland: 'Svizzera',
  Scotland: 'Scozia',
  Wales: 'Galles',
  Ireland: 'Irlanda',
  'Republic of Ireland': 'Irlanda',
  'Northern Ireland': 'Irlanda del Nord',
  Denmark: 'Danimarca',
  Norway: 'Norvegia',
  Sweden: 'Svezia',
  Poland: 'Polonia',
  Türkiye: 'Turchia',
  Turkey: 'Turchia',
  Greece: 'Grecia',
  Ukraine: 'Ucraina',
  Czechia: 'Repubblica Ceca',
  Hungary: 'Ungheria',
  Israel: 'Israele',
  Brazil: 'Brasile',
  Mexico: 'Messico',
  'United States': 'Stati Uniti',
  Japan: 'Giappone',
  Morocco: 'Marocco',
  'South Africa': 'Sudafrica',
  'New Zealand': 'Nuova Zelanda',
  Azerbaijan: 'Azerbaigian',
  Belarus: 'Bielorussia',
  Cyprus: 'Cipro',
  'Faroe Islands': 'Isole Faroe',
  Finland: 'Finlandia',
  Iceland: 'Islanda',
  Kazakhstan: 'Kazakistan',
  Latvia: 'Lettonia',
  Lithuania: 'Lituania',
  Luxembourg: 'Lussemburgo',
  Moldova: 'Moldavia',
  'North Macedonia': 'Macedonia del Nord',
  Slovakia: 'Slovacchia',
  'South Korea': 'Corea del Sud',
  'Saudi Arabia': 'Arabia Saudita',
  'Ivory Coast': 'Costa d’Avorio',
  Egypt: 'Egitto',
  Cameroon: 'Camerun',
  'Cape Verde': 'Capo Verde',
  'Congo DR': 'RD Congo',
  China: 'Cina',
  Jordan: 'Giordania',
};

/** A side as people call it: "Inter", "Bayern Monaco", "Porto", "Lakers". */
export const teamName = (s: Pick<Side, 'name' | 'short'>, lang: Lang): string =>
  (lang === 'it' ? TEAMS_IT[s.name] : undefined) ?? TEAMS[s.name] ?? s.short.replace(/^(FC|AC|AS) | FC$/, '');

/** Grands Prix in Italian, by the word before "Grand Prix". */
const GP_IT: Readonly<Record<string, string>> = {
  Australian: 'd’Australia',
  Chinese: 'di Cina',
  Japanese: 'del Giappone',
  Bahrain: 'del Bahrein',
  'Saudi Arabian': 'dell’Arabia Saudita',
  Miami: 'di Miami',
  Canadian: 'del Canada',
  Monaco: 'di Monaco',
  'Barcelona-Catalunya': 'di Barcellona',
  Austrian: 'd’Austria',
  British: 'di Gran Bretagna',
  Belgian: 'del Belgio',
  Hungarian: 'd’Ungheria',
  Dutch: 'd’Olanda',
  Italian: 'd’Italia',
  Spanish: 'di Spagna',
  Azerbaijan: 'dell’Azerbaigian',
  Singapore: 'di Singapore',
  'United States': 'degli Stati Uniti',
  'Mexico City': 'di Città del Messico',
  'São Paulo': 'di San Paolo',
  'Las Vegas': 'di Las Vegas',
  Qatar: 'del Qatar',
  'Abu Dhabi': 'di Abu Dhabi',
};

/** A race weekend's name, without its sponsor: "Belgian GP", "GP del Belgio". One not known stays as ESPN writes it. */
export function meetingName(name: string, lang: Lang): string {
  const head = /^(.*) Grand Prix$/.exec(name)?.[1];
  const place = head && Object.keys(GP_IT).find((p) => head === p || head.endsWith(` ${p}`));
  if (!place) return name;
  return lang === 'it' ? `GP ${GP_IT[place]}` : `${place} GP`;
}
