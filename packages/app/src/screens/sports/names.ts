// What ESPN writes and people say otherwise: teams ("Inter Milan" is Inter; Barcelona is Barcellona in Italian, Germany Deutschland in
// German) and
// Grands Prix, whose names carry their sponsor ("Etihad Airways Abu Dhabi Grand Prix").
import type { Side } from '@monktv/catalog';
import { countryName } from '@monktv/player/types';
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
/** Clubs and countries as each language calls them, where neither ESPN's name nor the country's is what people say. */
const LOCAL: Partial<Record<Lang, Readonly<Record<string, string>>>> = {
  it: {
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
    England: 'Inghilterra',
    Scotland: 'Scozia',
    Wales: 'Galles',
    'Northern Ireland': 'Irlanda del Nord',
    Netherlands: 'Olanda',
    Czechia: 'Repubblica Ceca',
    'Congo DR': 'RD Congo',
  },
  fr: {
    Barcelona: 'Barcelone',
    Sevilla: 'Séville',
    Valencia: 'Valence',
    Napoli: 'Naples',
    'FC Cologne': 'Cologne',
    'SC Freiburg': 'Fribourg',
    'Hamburg SV': 'Hambourg',
    'F.C. København': 'Copenhague',
    'Red Star Belgrade': 'Étoile rouge',
    England: 'Angleterre',
    Scotland: 'Écosse',
    Wales: 'Pays de Galles',
    'Northern Ireland': 'Irlande du Nord',
    'Congo DR': 'RD Congo',
  },
  es: {
    'Bayern Munich': 'Bayern Múnich',
    Napoli: 'Nápoles',
    'FC Cologne': 'Colonia',
    'SC Freiburg': 'Friburgo',
    'Hamburg SV': 'Hamburgo',
    Marseille: 'Marsella',
    Nice: 'Niza',
    'F.C. København': 'Copenhague',
    'Sparta Prague': 'Sparta Praga',
    'Red Star Belgrade': 'Estrella Roja',
    England: 'Inglaterra',
    Scotland: 'Escocia',
    Wales: 'Gales',
    'Northern Ireland': 'Irlanda del Norte',
    'Congo DR': 'RD Congo',
  },
  de: {
    'Bayern Munich': 'Bayern München',
    Napoli: 'Neapel',
    'FC Cologne': 'Köln',
    'Hamburg SV': 'Hamburg',
    Nice: 'Nizza',
    'F.C. København': 'Kopenhagen',
    'Sparta Prague': 'Sparta Prag',
    'Red Star Belgrade': 'Roter Stern',
    England: 'England',
    Scotland: 'Schottland',
    Wales: 'Wales',
    'Northern Ireland': 'Nordirland',
    'United States': 'USA',
    'Congo DR': 'DR Kongo',
  },
  pt: {
    'Bayern Munich': 'Bayern de Munique',
    'FC Cologne': 'Colônia',
    'SC Freiburg': 'Freiburg',
    'Hamburg SV': 'Hamburgo',
    Marseille: 'Olympique de Marselha',
    'F.C. København': 'Copenhague',
    'Sparta Prague': 'Sparta Praga',
    'Red Star Belgrade': 'Estrela Vermelha',
    England: 'Inglaterra',
    Scotland: 'Escócia',
    Wales: 'País de Gales',
    'Northern Ireland': 'Irlanda do Norte',
    Netherlands: 'Holanda',
    'Congo DR': 'RD Congo',
  },
  zh: {
    England: '英格兰',
    Scotland: '苏格兰',
    Wales: '威尔士',
    'Northern Ireland': '北爱尔兰',
    'Congo DR': '刚果（金）',
  },
  ja: {
    England: 'イングランド',
    Scotland: 'スコットランド',
    Wales: 'ウェールズ',
    'Northern Ireland': '北アイルランド',
    'United States': 'アメリカ',
    'South Korea': '韓国',
    China: '中国',
    'Congo DR': 'コンゴ民主共和国',
  },
  ko: {
    England: '잉글랜드',
    Scotland: '스코틀랜드',
    Wales: '웨일스',
    'Northern Ireland': '북아일랜드',
    'United States': '미국',
    'Congo DR': 'DR 콩고',
  },
};
/** Countries ESPN spells otherwise than the languages' data. */
const COUNTRY: Readonly<Record<string, string>> = {
  'Republic of Ireland': 'Ireland',
  Turkey: 'Türkiye',
  'Ivory Coast': 'Côte d’Ivoire',
  'Bosnia-Herzegovina': 'Bosnia & Herzegovina',
};

/** A side's name in a language, where that has its own. */
export const localName = (name: string, lang: Lang): string | undefined =>
  LOCAL[lang]?.[name] ?? countryName(COUNTRY[name] ?? name, lang);

/** A side as people call it: "Inter", "Bayern Monaco", "Porto", "Lakers". */
export const teamName = (s: Pick<Side, 'name' | 'short'>, lang: Lang): string =>
  localName(s.name, lang) ?? TEAMS[s.name] ?? s.short.replace(/^(FC|AC|AS) | FC$/, '');

/** Grands Prix by the word before "Grand Prix", in PRIX_LANGS' order. */
const PRIX_LANGS: readonly Lang[] = ['it', 'fr', 'es', 'de', 'pt', 'zh', 'ja', 'ko'];
const PRIX: Readonly<Record<string, string>> = {
  Australian:
    'GP d’Australia|GP d’Australie|GP de Australia|GP von Australien|GP da Austrália|澳大利亚大奖赛|オーストラリアGP|호주 GP',
  Chinese: 'GP di Cina|GP de Chine|GP de China|GP von China|GP da China|中国大奖赛|中国GP|중국 GP',
  Japanese: 'GP del Giappone|GP du Japon|GP de Japón|GP von Japan|GP do Japão|日本大奖赛|日本GP|일본 GP',
  Bahrain: 'GP del Bahrein|GP de Bahreïn|GP de Baréin|GP von Bahrain|GP do Bahrein|巴林大奖赛|バーレーンGP|바레인 GP',
  'Saudi Arabian':
    'GP dell’Arabia Saudita|GP d’Arabie saoudite|GP de Arabia Saudí|GP von Saudi-Arabien|GP da Arábia Saudita|沙特阿拉伯大奖赛|サウジアラビアGP|사우디아라비아 GP',
  Miami: 'GP di Miami|GP de Miami|GP de Miami|GP von Miami|GP de Miami|迈阿密大奖赛|マイアミGP|마이애미 GP',
  Canadian: 'GP del Canada|GP du Canada|GP de Canadá|GP von Kanada|GP do Canadá|加拿大大奖赛|カナダGP|캐나다 GP',
  Monaco: 'GP di Monaco|GP de Monaco|GP de Mónaco|GP von Monaco|GP de Mônaco|摩纳哥大奖赛|モナコGP|모나코 GP',
  'Barcelona-Catalunya':
    'GP di Barcellona|GP de Barcelone|GP de Barcelona|GP von Barcelona|GP de Barcelona|巴塞罗那大奖赛|バルセロナGP|바르셀로나 GP',
  Austrian:
    'GP d’Austria|GP d’Autriche|GP de Austria|GP von Österreich|GP da Áustria|奥地利大奖赛|オーストリアGP|오스트리아 GP',
  British:
    'GP di Gran Bretagna|GP de Grande-Bretagne|GP de Gran Bretaña|GP von Großbritannien|GP da Grã-Bretanha|英国大奖赛|イギリスGP|영국 GP',
  Belgian: 'GP del Belgio|GP de Belgique|GP de Bélgica|GP von Belgien|GP da Bélgica|比利时大奖赛|ベルギーGP|벨기에 GP',
  Hungarian:
    'GP d’Ungheria|GP de Hongrie|GP de Hungría|GP von Ungarn|GP da Hungria|匈牙利大奖赛|ハンガリーGP|헝가리 GP',
  Dutch:
    'GP d’Olanda|GP des Pays-Bas|GP de los Países Bajos|GP der Niederlande|GP da Holanda|荷兰大奖赛|オランダGP|네덜란드 GP',
  Italian: 'GP d’Italia|GP d’Italie|GP de Italia|GP von Italien|GP da Itália|意大利大奖赛|イタリアGP|이탈리아 GP',
  Spanish: 'GP di Spagna|GP d’Espagne|GP de España|GP von Spanien|GP da Espanha|西班牙大奖赛|スペインGP|스페인 GP',
  Azerbaijan:
    'GP dell’Azerbaigian|GP d’Azerbaïdjan|GP de Azerbaiyán|GP von Aserbaidschan|GP do Azerbaijão|阿塞拜疆大奖赛|アゼルバイジャンGP|아제르바이잔 GP',
  Singapore:
    'GP di Singapore|GP de Singapour|GP de Singapur|GP von Singapur|GP de Singapura|新加坡大奖赛|シンガポールGP|싱가포르 GP',
  'United States':
    'GP degli Stati Uniti|GP des États-Unis|GP de Estados Unidos|GP der USA|GP dos Estados Unidos|美国大奖赛|アメリカGP|미국 GP',
  'Mexico City':
    'GP di Città del Messico|GP de Mexico|GP de la Ciudad de México|GP von Mexiko-Stadt|GP da Cidade do México|墨西哥城大奖赛|メキシコシティGP|멕시코시티 GP',
  'São Paulo':
    'GP di San Paolo|GP de São Paulo|GP de São Paulo|GP von São Paulo|GP de São Paulo|圣保罗大奖赛|サンパウロGP|상파울루 GP',
  'Las Vegas':
    'GP di Las Vegas|GP de Las Vegas|GP de Las Vegas|GP von Las Vegas|GP de Las Vegas|拉斯维加斯大奖赛|ラスベガスGP|라스베이거스 GP',
  Qatar: 'GP del Qatar|GP du Qatar|GP de Catar|GP von Katar|GP do Catar|卡塔尔大奖赛|カタールGP|카타르 GP',
  'Abu Dhabi':
    'GP di Abu Dhabi|GP d’Abu Dhabi|GP de Abu Dabi|GP von Abu Dhabi|GP de Abu Dhabi|阿布扎比大奖赛|アブダビGP|아부다비 GP',
};

/** A race weekend's name, without its sponsor: "Belgian GP", "GP del Belgio". One not known stays as ESPN writes it. */
export function meetingName(name: string, lang: Lang): string {
  const head = /^(.*) Grand Prix$/.exec(name)?.[1];
  const place = head && Object.keys(PRIX).find((p) => head === p || head.endsWith(` ${p}`));
  if (!place) return name;
  return PRIX[place]!.split('|')[PRIX_LANGS.indexOf(lang)] ?? `${place} GP`;
}
