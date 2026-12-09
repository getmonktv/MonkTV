// What the showcase shows: Blender Studio's open films (CC BY, © Blender Foundation) with their real titles, years,
// directors and runtimes, a short synopsis of our own, and their official art from studio.blender.org (whose terms put
// all its artwork under CC BY 4.0 unless a file says otherwise); the film Sintel and a cut of its trailer from
// download.blender.org; and an invented line-up of channels whose guide airs these films. Nothing here is a real
// provider, broadcaster or account. No cast: with no photo of them, a title page would show their initials.

const STUDIO = 'https://studio.blender.org/files/public/thumbnail/';

export interface Film {
  slug: string;
  /** A TMDB-shaped id of our own (no request ever reaches TMDB). */
  id: number;
  title: string;
  year: number;
  /** Rounded from the film's length; absent where we could not check it. */
  minutes?: number;
  directors: string[];
  genres: number[];
  overview: string;
  /** studio.blender.org art: the film card's poster and the project page's still. */
  poster: string;
  backdrop: string;
  /** How much of the poster's height the card keeps: the top, down to above its billing block (the credits and the
   *  sponsors' logos), cropped to the same shape. */
  cut: number;
}

export const GENRES: Record<number, string> = {
  12: 'Adventure',
  14: 'Fantasy',
  16: 'Animation',
  18: 'Drama',
  27: 'Horror',
  28: 'Action',
  35: 'Comedy',
  99: 'Documentary',
  878: 'Science Fiction',
  10751: 'Family',
};

const film = (
  slug: string,
  id: number,
  title: string,
  year: number,
  minutes: number | undefined,
  directors: string[],
  genres: number[],
  overview: string,
  poster: string,
  backdrop: string,
  cut: number,
): Film => ({
  slug,
  id,
  title,
  year,
  ...(minutes ? { minutes } : {}),
  directors,
  genres,
  overview,
  poster: STUDIO + poster + '_m.webp',
  backdrop: STUDIO + backdrop + '_m.webp',
  cut,
});

/** In the order Home's trending row shows them: Sintel first (the billboard, the title page, the player). */
export const FILMS: Film[] = [
  film(
    'sintel',
    7100001,
    'Sintel',
    2010,
    15,
    ['Colin Levy'],
    [16, 14, 12],
    'A lone young woman crosses snowfields, cities and deserts to find the baby dragon she once nursed back to health, whatever it costs her.',
    '7b/1a/7b1ac6abc0c220d909b02a9c60500cf9',
    '03/f7/03f7b0d15c55b428680d4c6bb313f742',
    0.82,
  ),
  film(
    'sprite-fright',
    7100002,
    'Sprite Fright',
    2021,
    11,
    ['Matthew Luhn', 'Hjalti Hjálmarsson'],
    [16, 35, 27],
    'A group of rowdy teenagers hikes into an isolated forest and meets peaceful mushroom creatures that turn out to be an unexpected force of nature.',
    '0e/ba/0ebafd023db8012c9cf45729aae3f0a3',
    'ce/83/ce833b1d7d5862f1c6e64f7d5b8b0fc9',
    0.92,
  ),
  film(
    'tears-of-steel',
    7100003,
    'Tears of Steel',
    2012,
    12,
    ['Ian Hubert'],
    [878, 28],
    'In a ruined Amsterdam, a band of warriors and scientists tries to stop an army of robots by replaying the moment it all began: a painful break-up.',
    'a9/bc/a9bc1e6f8c771621f1dc7ed06cfbb11c',
    '3c/83/3c833d978e7de4b58eaa1a12be541664',
    0.84,
  ),
  film(
    'spring',
    7100004,
    'Spring',
    2019,
    8,
    ['Andy Goralczyk'],
    [16, 14],
    'A shepherd girl and her dog face ancient spirits so that the cycle of life can go on.',
    'b8/49/b84972d44b98524e033df9f2cb031c9d',
    'ea/65/ea65feaacf95911f39844e2ea97e68b5',
    0.79,
  ),
  film(
    'cosmos-laundromat',
    7100005,
    'Cosmos Laundromat: First Cycle',
    2015,
    12,
    ['Mathieu Auvray'],
    [16, 14, 35],
    'On a desolate island, a suicidal sheep named Franck meets Victor, a mysterious salesman who offers him the gift of a lifetime.',
    '94/55/94559f6e2562bfc8498072adcfa56dfa',
    '75/54/7554352c0ec78a8540a8e5f3b3671927',
    0.875,
  ),
  film(
    'big-buck-bunny',
    7100006,
    'Big Buck Bunny',
    2008,
    10,
    ['Sacha Goedegebure'],
    [16, 35, 10751],
    'A big, gentle rabbit’s quiet morning is spoiled by three rodent bullies, until he decides to get even.',
    'bd/04/bd0431f8cc0400345741fa9e05036d7e',
    '92/96/9296b1255fff3ef0e25da43f70616349',
    0.805,
  ),
  film(
    'charge',
    7100007,
    'Charge',
    2022,
    4,
    ['Hjalti Hjálmarsson'],
    [16, 878, 28],
    'In an energy-starved dystopia, an old man breaks into a battery factory and comes face to face with a deadly security droid.',
    'b5/70/b570f74834b1285d3c7d3b0d2931312f',
    'ae/13/ae134adfbfa91160947451873ab09c6d',
    0.82,
  ),
  film(
    'elephants-dream',
    7100008,
    'Elephants Dream',
    2006,
    11,
    ['Bassam Kurdali'],
    [16, 878],
    'Old Proog and young Emo wander the rooms of a vast, strange machine that seems to change as they go. The first open movie.',
    '18/4e/184ef8780b4449281ed1540a9821d94c',
    '04/77/0477dfea1d88a94ba1a75f99f433b8f6',
    0.825,
  ),
  film(
    'coffee-run',
    7100009,
    'Coffee Run',
    2020,
    3,
    ['Hjalti Hjálmarsson'],
    [16, 18],
    'Fuelled by caffeine, a young woman runs through the bittersweet memories of a past relationship.',
    'e1/61/e16126cd776e07cb2df9984884302271',
    '7a/43/7a43fa6b0bc44e62f1cbb21473800e07',
    0.835,
  ),
  film(
    'wing-it',
    7100010,
    'Wing It!',
    2023,
    undefined,
    ['Rik Schutte'],
    [16, 35],
    'An uptight engineer gets an unwelcome visit from an eager would-be pilot, and both are launched into the sky in an out-of-control space shuttle.',
    '5a/7f/5a7f8d34e775b6697359b0b346768b00',
    'c2/6d/c26d3b56aeb6bc9bf1ba6ee8e27b7ccd',
    0.795,
  ),
  film(
    'agent-327',
    7100011,
    'Agent 327: Operation Barbershop',
    2017,
    4,
    ['Colin Levy', 'Hjalti Hjálmarsson'],
    [16, 28, 35],
    'Undercover in an old barbershop, Agent 327 finds the barber far more dangerous than his haircuts.',
    '9c/6c/9c6c0e494cc2603ec7c67c5ef8cf3e24',
    '37/cd/37cdbd9f849e917fcb4c7269cba43343',
    0.82,
  ),
  film(
    'caminandes-3',
    7100012,
    'Caminandes: Llamigos',
    2016,
    3,
    ['Pablo Vazquez'],
    [16, 35, 10751],
    'In the Patagonian winter, Koro the llama fights for a single berry, until a hungry penguin turns up with the same idea.',
    'fe/e4/fee4b4ac994a3876e7fd952988d9ccb9',
    '6e/84/6e84fd08dda59d66aeb2152cb879f160',
    0.85,
  ),
  film(
    'hero',
    7100013,
    'Hero',
    2018,
    undefined,
    ['Daniel Martínez Lara'],
    [16, 12],
    'A short adventure drawn in 2D inside Blender’s 3D space, made to show what its Grease Pencil can do.',
    '47/87/4787fcf7db77c2c751fb052d8313f9df',
    'd7/ee/d7ee634f13f6adacfaaf8e1017148bdc',
    1,
  ),
  film(
    'glass-half',
    7100014,
    'Glass Half',
    2015,
    3,
    ['Beorn Leonard'],
    [16, 35],
    'Two art critics argue in a gallery, and each sees something very different in the same paintings.',
    '1d/4e/1d4ee689dd4c0d08ea7357041f040d6b',
    'ca/e4/cae4b30a27c3a0fe21d494d20b4fce83',
    0.79,
  ),
  film(
    'caminandes-2',
    7100015,
    'Caminandes: Gran Dillama',
    2013,
    2,
    ['Pablo Vazquez'],
    [16, 35, 10751],
    'Koro the llama wants the grass on the other side of an electric fence, and will try anything to reach it.',
    '68/96/68965b9b766cc7b45a50479bc622201e',
    '80/4b/804beb324d82e98db44d8308d9e6f495',
    0.8,
  ),
  film(
    'dailydweebs',
    7100016,
    'The Daily Dweebs',
    2017,
    1,
    ['Hjalti Hjálmarsson'],
    [16, 35, 10751],
    'A one-minute comedy about an adorable dog on an emotional rollercoaster.',
    '44/3c/443cbbca1b63fd9091deb826ef4fd0f1',
    '61/64/6164ee908b8421a93f2914e04d9705ff',
    0.805,
  ),
];

/** The project pages the facts and art come from. */
export const projectPage = (f: Film): string => `https://studio.blender.org/projects/${f.slug}/`;

/** Blender Studio's making-of documentaries, aired by the guide's documentary channel (their real titles and lengths). */
export const DOCUMENTARIES = [
  {
    title: 'Sintel Documentary',
    minutes: 58,
    about: 'Ali Boubred follows the Durian team through the making of Sintel.',
  },
  {
    title: 'Tears of Steel: Throw It in the Canal',
    minutes: 45,
    about: 'How a small crew shot and finished Tears of Steel in Amsterdam with open source tools.',
  },
  {
    title: 'Making of Elephants Dream',
    minutes: 28,
    about: 'The first open movie, from the artists who made it.',
  },
  {
    title: 'Making of Big Buck Bunny',
    minutes: 22,
    about: 'The Peach team on fur, birds and a very big rabbit.',
  },
];

/** What the films play: Sintel itself (CC BY 3.0, Blender Foundation; 1.2 GB, H.264 and AC-3, remuxed once to MP4
 *  with AAC), from `at` (4:27, a close-up of Sintel in the town) on. */
export const FILM = {
  url: 'https://download.blender.org/durian/movies/Sintel.2010.1080p.mkv',
  at: 267,
};

/** What the channels play: Sintel's trailer (CC BY 3.0, Blender Foundation), seconds 22 to 36, as MPEG-TS. */
export const TRAILER = {
  url: 'https://download.blender.org/durian/trailer/sintel_trailer-1080p.mp4',
  from: 22,
  seconds: 14,
};

/** An invented line-up: neutral names, no logos. `films`: what each airs, by slug, in a loop; `docs`: the
 *  documentaries instead. */
export const CHANNELS = [
  {
    num: 1,
    name: 'Lumen One',
    group: 'Cinema',
    films: ['sintel', 'tears-of-steel', 'cosmos-laundromat', 'spring'],
  },
  {
    num: 2,
    name: 'Northlight',
    group: 'Cinema',
    films: ['elephants-dream', 'sprite-fright', 'sintel', 'charge'],
  },
  {
    num: 3,
    name: 'Paper Lantern',
    group: 'Animation',
    films: ['spring', 'coffee-run', 'hero', 'big-buck-bunny'],
  },
  {
    num: 4,
    name: 'Little Reels',
    group: 'Kids',
    films: ['big-buck-bunny', 'caminandes-2', 'caminandes-3', 'wing-it'],
  },
  {
    num: 5,
    name: 'Matinee',
    group: 'Cinema',
    films: ['cosmos-laundromat', 'agent-327', 'tears-of-steel', 'glass-half'],
  },
  {
    num: 6,
    name: 'Short Stories',
    group: 'Animation',
    films: ['coffee-run', 'charge', 'glass-half', 'dailydweebs'],
  },
  {
    num: 7,
    name: 'Behind the Frame',
    group: 'Documentary',
    films: [] as string[],
    docs: true,
  },
  {
    num: 8,
    name: 'Night Owl',
    group: 'Cinema',
    films: ['sprite-fright', 'elephants-dream', 'sintel', 'agent-327'],
  },
  {
    num: 9,
    name: 'Open Air',
    group: 'Kids',
    films: ['caminandes-3', 'wing-it', 'dailydweebs', 'spring'],
  },
];
