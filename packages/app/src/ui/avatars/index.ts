// The profile avatars: the app's own brush drawings (README.md beside this file), each a subject in ink on a tinted
// disc over its ground. Drawn as vectors (AvatarArt) from art.ts, which scripts/avatars.ts writes with the SVG files.
import { AVATAR_ART, AVATAR_SEAL } from './art';

export type AvatarArtData = (typeof AVATAR_ART)[number];

const BY_ID = new Map<string, AvatarArtData>(AVATAR_ART.map((a) => [a.id, a]));

/** An avatar's drawing, if `id` is one. */
export const avatarArt = (id: string | undefined): AvatarArtData | undefined => (id ? BY_ID.get(id) : undefined);

/** A shape's colour in its avatar. Fixed in every theme (docs/design.md › Colour: avatars keep their own colours). */
export const avatarFill = (a: AvatarArtData, fill: AvatarArtData['layers'][number][0]): string =>
  fill === 'ink' ? a.ink : fill === 'seal' ? AVATAR_SEAL : a.wash;

/** The ids drawn, in the generator's order (a test checks they are state's AVATAR_IDS). */
export const AVATAR_ART_IDS: readonly string[] = AVATAR_ART.map((a) => a.id);

/** The letters on an initial's tile: white on every AVATAR_COLORS colour, in every theme. */
export const AVATAR_INK = '#FFFFFF';
export const AVATAR_INK_SOFT = 'rgba(255,255,255,0.7)';
/** The "none" tile (the initial) in the avatar picker: flat. */
export const NO_AVATAR = '#2E2925';
