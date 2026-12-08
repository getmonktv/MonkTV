import { afterEach, describe, expect, it } from 'vitest';
import { languageEndonym, languageKey, languageName, languageTag } from '../src/types';

// ISO 639-2 (Library of Congress): each ISO 639-1 language as 'B/T=1' (one code when B and T are the same). 'bh'
// (Bihari) is left out: ISO withdrew it.
const ISO = (
  'aar=aa abk=ab afr=af aka=ak alb/sqi=sq amh=am ara=ar arg=an arm/hye=hy asm=as ava=av ave=ae aym=ay aze=az bak=ba ' +
  'bam=bm baq/eus=eu bel=be ben=bn bis=bi bos=bs bre=br bul=bg bur/mya=my cat=ca cha=ch che=ce chi/zho=zh chu=cu ' +
  'chv=cv cor=kw cos=co cre=cr cze/ces=cs dan=da div=dv dut/nld=nl dzo=dz eng=en epo=eo est=et ewe=ee fao=fo fij=fj ' +
  'fin=fi fre/fra=fr fry=fy ful=ff geo/kat=ka ger/deu=de gla=gd gle=ga glg=gl glv=gv gre/ell=el grn=gn guj=gu hat=ht ' +
  'hau=ha heb=he her=hz hin=hi hmo=ho hrv=hr hun=hu ibo=ig ice/isl=is ido=io iii=ii iku=iu ile=ie ina=ia ind=id ' +
  'ipk=ik ita=it jav=jv jpn=ja kal=kl kan=kn kas=ks kau=kr kaz=kk khm=km kik=ki kin=rw kir=ky kom=kv kon=kg kor=ko ' +
  'kua=kj kur=ku lao=lo lat=la lav=lv lim=li lin=ln lit=lt ltz=lb lub=lu lug=lg mac/mkd=mk mah=mh mal=ml mao/mri=mi ' +
  'mar=mr may/msa=ms mlg=mg mlt=mt mon=mn nau=na nav=nv nbl=nr nde=nd ndo=ng nep=ne nno=nn nob=nb nor=no nya=ny ' +
  'oci=oc oji=oj ori=or orm=om oss=os pan=pa per/fas=fa pli=pi pol=pl por=pt pus=ps que=qu roh=rm rum/ron=ro run=rn ' +
  'rus=ru sag=sg san=sa sin=si slo/slk=sk slv=sl sme=se smo=sm sna=sn snd=sd som=so sot=st spa=es srd=sc srp=sr ' +
  'ssw=ss sun=su swa=sw swe=sv tah=ty tam=ta tat=tt tel=te tgk=tg tgl=tl tha=th tib/bod=bo tir=ti ton=to tsn=tn ' +
  'tso=ts tuk=tk tur=tr twi=tw uig=ug ukr=uk urd=ur uzb=uz ven=ve vie=vi vol=vo wel/cym=cy wln=wa wol=wo xho=xh ' +
  'yid=yi yor=yo zha=za zul=zu'
)
  .split(' ')
  .map((p) => {
    const [three, one] = p.split('=') as [string, string];
    return { one, three: three.split('/') };
  });

// What OpenSubtitles v3 answered for one film (opensubtitles-v3.strem.io/subtitles/movie/tt15398776.json), named in
// Italian.
const OPENSUBTITLES_V3: Record<string, string> = {
  ara: 'Arabo',
  ben: 'Bengalese',
  bul: 'Bulgaro',
  ces: 'Ceco',
  dan: 'Danese',
  deu: 'Tedesco',
  ell: 'Greco',
  eng: 'Inglese',
  fas: 'Persiano',
  fin: 'Finlandese',
  fra: 'Francese',
  hrv: 'Croato',
  ind: 'Indonesiano',
  ita: 'Italiano',
  jpn: 'Giapponese',
  kor: 'Coreano',
  msa: 'Malese',
  nld: 'Olandese',
  pol: 'Polacco',
  ron: 'Rumeno',
  rus: 'Russo',
  sin: 'Singalese',
  spa: 'Spagnolo',
  spl: 'Spagnolo (America Latina)',
  spn: 'Spagnolo',
  sqi: 'Albanese',
  srp: 'Serbo',
  swe: 'Svedese',
  tha: 'Thailandese',
  tur: 'Turco',
  urd: 'Urdu',
  vie: 'Vietnamita',
};

const DN = Object.getOwnPropertyDescriptor(Intl, 'DisplayNames');
afterEach(() => {
  if (DN) Object.defineProperty(Intl, 'DisplayNames', DN);
});

describe('a language', () => {
  it('names every ISO 639-1 language from its two-letter, B and T codes, in Italian and English', () => {
    expect(ISO).toHaveLength(183);
    for (const { one, three } of ISO) {
      for (const c of three) expect([c, languageKey(c)]).toEqual([c, languageKey(one)]);
      for (const lang of ['it', 'en']) {
        const n = languageName(one, lang)!;
        expect([one, n]).not.toEqual([one, languageKey(one).toUpperCase()]);
        expect(languageName(three[0], lang)).toBe(n);
      }
    }
    // The two letters were wrong for many: 'ces' is Czech, not Chechen ('ce').
    expect(languageKey('ces')).toBe('cs');
    expect(languageKey('fre')).toBe('fr');
    expect(languageName('ger', 'en')).toBe('German');
    expect(languageName('chi', 'it')).toBe('Cinese');
  });

  it("names everything OpenSubtitles v3 answers, with no engine's Intl.DisplayNames (Hermes, old TVs)", () => {
    Object.defineProperty(Intl, 'DisplayNames', { value: undefined, configurable: true });
    for (const [code, name] of Object.entries(OPENSUBTITLES_V3))
      expect([code, languageName(code, 'it')]).toEqual([code, name]);
    expect(languageName('sin', 'en')).toBe('Sinhala');
    expect(languageName('urd', 'en')).toBe('Urdu');
    expect(languageName('fas', 'en')).toBe('Persian');
  });

  it("reads OpenSubtitles' own codes, three letters and two", () => {
    const tags: Record<string, string> = {
      pob: 'pt-BR',
      pb: 'pt-BR',
      pom: 'pt-MZ',
      pm: 'pt-MZ',
      spl: 'es-419',
      ea: 'es-419',
      spn: 'es',
      sp: 'es',
      zht: 'zh-Hant',
      zt: 'zh-Hant',
      zhe: 'zh',
      ze: 'zh',
      zhc: 'yue',
      jpe: 'ja',
      mne: 'sr',
      me: 'sr',
      scc: 'sr',
      sy: 'syr',
      at: 'ast',
      ex: 'ext',
      ma: 'mni',
      sx: 'sat',
      tp: 'tok',
      pr: 'fa',
    };
    for (const [code, tag] of Object.entries(tags)) expect([code, languageTag(code)]).toEqual([code, tag]);
    expect(languageName('pob', 'it')).toBe('Portoghese (Brasile)');
    expect(languageName('ea', 'en')).toBe('Spanish (Latin America)');
    expect(languageName('zht', 'it')).toBe('Cinese (tradizionale)');
    expect(languageName('sx', 'it')).toBe('Santali');
    expect(languageName('ma', 'en')).toBe('Manipuri');
  });

  it('keeps a three-letter key and a name for a language with no two-letter code', () => {
    const names: Record<string, [it: string, en: string]> = {
      ast: ['Asturiano', 'Asturian'],
      sat: ['Santali', 'Santali'],
      mni: ['Manipuri', 'Manipuri'],
      syr: ['Siriaco', 'Syriac'],
      yue: ['Cantonese', 'Cantonese'],
      fil: ['Filippino', 'Filipino'],
      haw: ['Hawaiano', 'Hawaiian'],
    };
    for (const [code, [it_, en]] of Object.entries(names)) {
      expect(languageKey(code)).toBe(code);
      expect([languageName(code, 'it'), languageName(code, 'en')]).toEqual([it_, en]);
    }
    // A macrolanguage's member is the macrolanguage; an old code its new one.
    expect(languageKey('cmn')).toBe('zh');
    expect(languageKey('arb')).toBe('ar');
    expect(languageKey('iw')).toBe('he');
    expect(languageKey('tgl')).toBe(languageKey('tl'));
  });

  it('keeps the region or script that reads differently, and is the same language as without it', () => {
    const tags: Record<string, string> = {
      'pt-BR': 'pt-BR',
      'pt-PT': 'pt',
      'es-419': 'es-419',
      'es-ES': 'es',
      es_MX: 'es-MX',
      'fr-CA': 'fr-CA',
      'en-US': 'en',
      'en-GB': 'en',
      'it-IT': 'it',
      'zh-Hant': 'zh-Hant',
      'zh-TW': 'zh-Hant',
      'zh-HK': 'zh-Hant',
      'zh-Hans': 'zh',
      'zh-CN': 'zh',
      'sr-Latn': 'sr-Latn',
      'sr-Cyrl': 'sr',
      'uz-Arab': 'uz-Arab',
      'de-DE-x-private': 'de',
    };
    for (const [code, tag] of Object.entries(tags)) expect([code, languageTag(code)]).toEqual([code, tag]);
    expect(languageKey('pt-BR')).toBe(languageKey('por'));
    expect(languageName('pt-BR', 'it')).toBe('Portoghese (Brasile)');
    expect(languageName('es-419', 'it')).toBe('Spagnolo (America Latina)');
    expect(languageName('zh-TW', 'it')).toBe('Cinese (tradizionale)');
    expect(languageName('zh-Hant', 'en')).toBe('Chinese (Traditional)');
    expect(languageName('sr-Latn', 'en')).toBe('Serbian (Latin)');
    expect(languageName('fr-CA', 'en')).toBe('French (Canada)');
  });

  it('reads a language written as its name, in English, Italian or itself', () => {
    expect(languageTag('English')).toBe('en');
    expect(languageTag('Italiano')).toBe('it');
    expect(languageTag('Deutsch')).toBe('de');
    expect(languageTag('Español')).toBe('es');
    // A code stays a code: 'ga' is Irish, not Ga.
    expect(languageTag('ga')).toBe('ga');
    expect(languageEndonym('deu')).toBe('Deutsch');
    expect(languageEndonym('pob')).toBe('Português');
  });

  it('names an unknown code by itself in capitals, and none for no language', () => {
    expect(languageName('isv', 'it')).toBe('ISV');
    expect(languageName('xyz', 'en')).toBe('XYZ');
    for (const code of ['und', 'mul', 'zxx', 'mis', '', ' ', undefined, 'not a language', '12']) {
      expect(languageTag(code)).toBe('');
      expect(languageName(code, 'it')).toBeUndefined();
    }
  });
});
