// The profile avatars: the app's own friendly brush drawings (README.md beside this file), each a subject painted on
// a tinted disc over its ground, in its own colours in every theme. Drawn as vectors (AvatarArt) from art.ts, which
// scripts/avatars.ts writes with the SVG files.
import { AVATAR_ART } from './art';

export type AvatarArtData = (typeof AVATAR_ART)[number];

const BY_ID = new Map<string, AvatarArtData>(AVATAR_ART.map((a) => [a.id, a]));

/** An avatar's drawing, if `id` is one. */
export const avatarArt = (id: string | undefined): AvatarArtData | undefined => (id ? BY_ID.get(id) : undefined);

/** The ids drawn, in the generator's order (a test checks they are state's AVATAR_IDS). */
export const AVATAR_ART_IDS: readonly string[] = AVATAR_ART.map((a) => a.id);

/** The letters on an initial's tile: white on every AVATAR_COLORS colour, in every theme. */
export const AVATAR_INK = '#FFFFFF';
export const AVATAR_INK_SOFT = 'rgba(255,255,255,0.7)';
/** The "none" tile (the initial) in the avatar picker: flat. */
export const NO_AVATAR = '#2E2925';
