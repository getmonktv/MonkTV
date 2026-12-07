// The profile avatars, as ARVIO's: 84 of Microsoft's Fluent Emoji 3D (MIT: github.com/microsoft/fluentui-emoji), 160 px
// WebP, each on a dark gradient of its own, in four categories of 21. Ids 1-84 and their order are ARVIO's. One file
// each: only those shown are loaded and decoded (the web build never inlines them: apps/web/vite.config.ts).
import a1 from './1.webp';
import a2 from './2.webp';
import a3 from './3.webp';
import a4 from './4.webp';
import a5 from './5.webp';
import a6 from './6.webp';
import a7 from './7.webp';
import a8 from './8.webp';
import a9 from './9.webp';
import a10 from './10.webp';
import a11 from './11.webp';
import a12 from './12.webp';
import a13 from './13.webp';
import a14 from './14.webp';
import a15 from './15.webp';
import a16 from './16.webp';
import a17 from './17.webp';
import a18 from './18.webp';
import a19 from './19.webp';
import a20 from './20.webp';
import a21 from './21.webp';
import a22 from './22.webp';
import a23 from './23.webp';
import a24 from './24.webp';
import a25 from './25.webp';
import a26 from './26.webp';
import a27 from './27.webp';
import a28 from './28.webp';
import a29 from './29.webp';
import a30 from './30.webp';
import a31 from './31.webp';
import a32 from './32.webp';
import a33 from './33.webp';
import a34 from './34.webp';
import a35 from './35.webp';
import a36 from './36.webp';
import a37 from './37.webp';
import a38 from './38.webp';
import a39 from './39.webp';
import a40 from './40.webp';
import a41 from './41.webp';
import a42 from './42.webp';
import a43 from './43.webp';
import a44 from './44.webp';
import a45 from './45.webp';
import a46 from './46.webp';
import a47 from './47.webp';
import a48 from './48.webp';
import a49 from './49.webp';
import a50 from './50.webp';
import a51 from './51.webp';
import a52 from './52.webp';
import a53 from './53.webp';
import a54 from './54.webp';
import a55 from './55.webp';
import a56 from './56.webp';
import a57 from './57.webp';
import a58 from './58.webp';
import a59 from './59.webp';
import a60 from './60.webp';
import a61 from './61.webp';
import a62 from './62.webp';
import a63 from './63.webp';
import a64 from './64.webp';
import a65 from './65.webp';
import a66 from './66.webp';
import a67 from './67.webp';
import a68 from './68.webp';
import a69 from './69.webp';
import a70 from './70.webp';
import a71 from './71.webp';
import a72 from './72.webp';
import a73 from './73.webp';
import a74 from './74.webp';
import a75 from './75.webp';
import a76 from './76.webp';
import a77 from './77.webp';
import a78 from './78.webp';
import a79 from './79.webp';
import a80 from './80.webp';
import a81 from './81.webp';
import a82 from './82.webp';
import a83 from './83.webp';
import a84 from './84.webp';

/** Avatar `id`'s image at `id - 1`: the bundler's URL on the DOM, Metro's asset id on native. */
export const AVATAR_IMAGES: readonly (string | number)[] = [
  a1,
  a2,
  a3,
  a4,
  a5,
  a6,
  a7,
  a8,
  a9,
  a10,
  a11,
  a12,
  a13,
  a14,
  a15,
  a16,
  a17,
  a18,
  a19,
  a20,
  a21,
  a22,
  a23,
  a24,
  a25,
  a26,
  a27,
  a28,
  a29,
  a30,
  a31,
  a32,
  a33,
  a34,
  a35,
  a36,
  a37,
  a38,
  a39,
  a40,
  a41,
  a42,
  a43,
  a44,
  a45,
  a46,
  a47,
  a48,
  a49,
  a50,
  a51,
  a52,
  a53,
  a54,
  a55,
  a56,
  a57,
  a58,
  a59,
  a60,
  a61,
  a62,
  a63,
  a64,
  a65,
  a66,
  a67,
  a68,
  a69,
  a70,
  a71,
  a72,
  a73,
  a74,
  a75,
  a76,
  a77,
  a78,
  a79,
  a80,
  a81,
  a82,
  a83,
  a84,
];

/** Each avatar's background, top and bottom colours (ARVIO's), at `id - 1`. Fixed in every theme. */
const GRADIENTS =
  '2A18003D2508 1A15082D2010 2A14003A2008 1A18102A2518 0A1520152535 101A101A2A1A 1A10302A1A45 0A1A10152A18 18182A252540 2A1A083A2810 1A1A1A2A2828 0A0A2015153A 2A0A183A1025 1A1A202A2A35 1010201A1A35 1A0A202A1535 2A20003A3008 2A0A003A1508 0A1A08152A12 1A0A082A1510 1A10252A1A3A 081A18102A28 0A151015251A 2A20083A3010 1A10082A1A10 1A1A202A2535 2A1A083A2510 0A1A08152A15 1A15082A2010 2A1A003A2808 2A18003A2508 1A1A1A2A2828 1A1A202A2530 0A1520152538 1A0A182A1528 1A10252A1A38 0A151015251A 1A15102A2018 1A15082A2010 1A10082A1A10 1A1A202A2535 2A10203A1830 1A15082A2010 1A10252A1A38 2A1A003A2808 2A0A183A1025 2A1A003A2808 1A1A282A2538 1A1A202A2530 2A18003A2508 2A0A0A3A1515 1A10202A1830 0A1520152538 2A1A083A2510 1A1A1A2A2828 1A1A202A2A35 2A1A083A2510 1A10252A1A38 2A20003A3008 1A0A252A1538 1A1A1A2A2828 1A1A202A2530 1A1A1A2A2828 2A0A183A1025 1A15082A2010 0A1520152538 0A151015251A 1A0A082A1510 2A0A0A3A1515 1A10252A1A38 0A1520152538 2A10203A1830 2A0A103A1518 2A0A183A1025 2A10203A1830 0A1A08152A12 0A151015251A 2A10083A1A10 0A0A2015153A 0A1A08152A15 1A1A282A2538 1A10202A1830 2A10083A1A10 0A1A08152A12';

/** The letters on an avatar (an initial, "Aa"): white on every avatar's colours, in every theme. */
export const AVATAR_INK = '#FFFFFF';
export const AVATAR_INK_SOFT = 'rgba(255,255,255,0.7)';
/** The "none" tile (the initial) in the avatar picker. */
export const NO_AVATAR = ['#2A2A2A', '#333333'];

/** Avatar `id`'s background, top to bottom. */
export function avatarGradient(id: number): [string, string] {
  const at = (id - 1) * 13;
  const g = id >= 1 ? GRADIENTS.slice(at, at + 12) : '';
  return g.length === 12 ? [`#${g.slice(0, 6)}`, `#${g.slice(6)}`] : ['#1A1A1A', '#2D2D2D'];
}

export type AvatarCategory = 'animals' | 'characters' | 'media' | 'nature';

/** ARVIO's categories, in its order: its first six of each, then the fifteen it added. */
export const AVATAR_CATEGORIES: readonly { id: AvatarCategory; avatars: readonly number[] }[] = (
  ['animals', 'characters', 'media', 'nature'] as const
).map((id, c) => ({
  id,
  avatars: Array.from({ length: 21 }, (_, i) => (i < 6 ? c * 6 + i + 1 : 25 + c * 15 + i - 6)),
}));
