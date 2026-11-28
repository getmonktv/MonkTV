// Synthetic word lists. Every name in the fixtures is assembled from these invented words; nothing here
// is a real channel, title, brand or host. Patterns (prefixes, tags, tokens) follow the R-data counts.

export const BRAND_A = ['Aurora', 'Borea', 'Cirro', 'Delta', 'Eolo', 'Fiordo', 'Gaia', 'Iride', 'Lumen', 'Maestrale',
  'Nembo', 'Orsa', 'Pleiade', 'Quarzo', 'Rugiada', 'Selene', 'Tramonto', 'Urano', 'Vespero', 'Zefiro', 'Alba', 'Brina',
  'Corallo', 'Duna', 'Ebano', 'Felce', 'Granito', 'Ibisco', 'Lavanda', 'Mirto', 'Nebbia', 'Ombra', 'Perla', 'Ruscello'];
export const BRAND_B = ['Uno', 'Due', 'Tre', 'Quattro', 'Cinque', 'Sei', 'Sette', 'Nove', 'Plus', 'Max', 'Live', 'Mondo',
  'Sport', 'Cinema', 'News', 'Kids', 'Doc', 'Musica', 'Viaggi', 'Cucina', 'Storia', 'Natura', 'Motori', 'Arena'];
export const PREFIXES = ['US:', 'USA:', 'CA:', 'IT:', 'SWISS:', 'AL:', 'EX YU:'];
export const PREFIX_W = [1162, 283, 262, 215, 173, 60, 50];
export const FEEDS = ['[DVS]', '[STEL]', '[KALI]', '[NOVA]', '[DAB]'];
export const QUALITY = [['HD', 0.232], ['FHD', 0.08], ['Full HD', 0.018], ['SD', 0.065], ['HEVC', 0.012], ['H265', 0.006], ['4K', 0.006], ['UHD', 0.004], ['RAW', 0.004], ['HDR PLUS', 0.002]];
export const FLAGS = { it: '\u{1F1EE}\u{1F1F9}', world: '\u{1F30D}', us: '\u{1F1FA}\u{1F1F8}', ch: '\u{1F1E8}\u{1F1ED}', ca: '\u{1F1E8}\u{1F1E6}', de: '\u{1F1E9}\u{1F1EA}' };
export const LIVE_CAT_WORDS = ['Intrattenimento', 'Notizie', 'Sport', 'Calcio Arena', 'Cinema', 'Bambini', 'Documentari', 'Musica',
  'Regionali', 'Radio', 'Motori', 'Eventi', 'Lifestyle', 'Cultura', 'Religione', 'Shopping', 'Meteo', 'Tennis', 'Basket', 'Ciclismo'];
export const LIVE_CAT_FEEDS = ['(Nord)', '(SAT)', '(Cavo)', '(Stella)', '(RAW)', '(Mare)'];
export const SEPARATOR_STYLES = [(w) => `---${w}---`, (w) => `⭐ ----- ${w.toUpperCase()} ----- ⭐`, (w) => `##### ${w} #####`, (w) => `====== ${w} ======`];

export const TITLE_A = ['Il', 'La', 'Lo', 'Gli', 'Le', 'Un', 'Una', 'The', 'A'];
export const TITLE_W = ['Viaggio', 'Segreto', 'Ritorno', 'Notte', 'Giardino', 'Ombra', 'Promessa', 'Isola', 'Silenzio', 'Fiume',
  'Inverno', 'Specchio', 'Labirinto', 'Orizzonte', 'Faro', 'Vento', 'Sentiero', 'Castello', 'Deserto', 'Ponte', 'Lettera',
  'Stazione', 'Maschera', 'Tempesta', 'Bussola', 'Coraggio', 'Destino', 'Eco', 'Frontiera', 'Lanterna', 'Miraggio', 'Nido',
  'Oceano', 'Passaggio', 'Quaderno', 'Rifugio', 'Sogno', 'Torre', 'Valle', 'Zattera', 'Archive', 'Signal', 'Harbor', 'Ember'];
export const TITLE_C = ['di Pietra', 'del Nord', 'Perduto', 'Infinito', 'd\'Argento', 'Nascosto', 'Lontano', 'di Mezzanotte',
  'Selvaggio', 'Proibito', 'Sommerso', 'Dorato', 'of Glass', 'Rising', 'Returns', 'Part II'];
export const VOD_CAT_WORDS = ['Prime Visioni', 'FHD 1080p', '4K UHD', 'Azione', 'Commedia', 'Drammatico', 'Animazione',
  'Fantascienza', 'Horror', 'Thriller', 'Avventura', 'Documentari', 'Film 2026', 'Film 2025', 'I Piu Apprezzati', 'Karaoke',
  'Western', 'Guerra', 'Biografico', 'Musical', 'Sottotitolati', 'Classici'];
export const SERIES_CAT_WORDS = ['Serie TV A-B-C', 'Serie TV D-E-F', 'Serie TV G-H-I', 'Serie TV L-M-N', 'Serie TV O-P-Q',
  'Serie TV R-S-T', 'Serie TV U-V-Z', 'Piattaforma Rossa', 'Piattaforma Blu', 'Anime', 'Soap', 'Docuserie'];
export const PLOT_W = ['una', 'storia', 'di', 'amicizia', 'che', 'attraversa', 'il', 'tempo', 'e', 'lo', 'spazio', 'tra',
  'segreti', 'famiglia', 'citta', 'mare', 'notte', 'giorno', 'scelte', 'difficili', 'nuovo', 'inizio', 'viaggio', 'verso'];
export const PEOPLE_F = ['Marta', 'Luca', 'Giulia', 'Paolo', 'Sara', 'Enzo', 'Irene', 'Bruno', 'Clara', 'Dario', 'Elena', 'Fabio'];
export const PEOPLE_L = ['Rossetti', 'Bianchini', 'Verdelli', 'Marroni', 'Grigiotti', 'Azzurri', 'Neroni', 'Viola', 'Ambra', 'Corvi'];
export const GENRES = ['Dramma', 'Commedia', 'Azione', 'Thriller', 'Avventura', 'Animazione', 'Fantascienza', 'Documentario'];
export const ADULT_CAT_NAMES = ['XXX Adulti', 'Adult 18+', 'Hot Night', 'Erotico'];
export const PROG_W = ['Notiziario', 'Mattina Insieme', 'Il Dottore di Valle', 'Quiz della Sera', 'Cartoni', 'Meteo', 'Film',
  'Documentario: Oceani', 'Telefilm', 'Talk Show', 'Partita in Diretta', 'Rubrica Salute', 'Cucina Facile', 'Musica Live'];
