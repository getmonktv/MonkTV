# Profile avatars

The app's own avatars: 18 brush subjects in the Ink & seal identity (`docs/design.md` › Avatars), drawn for MonkTV.
Each is a subject in ink on a tinted disc over its ground, in a 100-unit square, with no filter, mask or stroke: every
rough edge and dry tail is a fixed filled shape, so every device draws the same pixels.

| Category | Avatars (picker order)                          |
| -------- | ----------------------------------------------- |
| animals  | cat, rabbit, fox, owl, crane, koi               |
| media    | popcorn, clapper, reel, ticket, lantern, camera |
| nature   | bamboo, wave, mountain, blossom, ginkgo, bonsai |

- Light grounds (ochre, clay, sage, indigo wash, stone) carry Ink `#1B1713`; dark ones (night, indigo, moss, clay
  night) carry Paper `#F2EBDD`. The disc is the ground 9 % towards the ink. Seal `#E0432A` only as a small accent: the
  crane's crown, the koi's patches, the popcorn stripes, the mountain's sun.
- Colours are fixed in every theme (avatars are outside the palette). The holder clips the square: a rounded square
  on tiles and in the picker, a circle in the menu.

## Files

- `<id>.svg`: each avatar, to open and review.
- `art.ts`: the same shapes as path data, which `ui/AvatarArt.tsx` draws with react-native-svg.
- Both are written by `scripts/avatars.ts` (`node scripts/avatars.ts`): the subjects are built there from brush
  strokes (a centreline with a pressed width, rough edges from a fixed seed, an optional dry tail of strands), ink
  drops and brushed shapes. Change a drawing there, never in the outputs.

## Ids and older avatars

A profile stores its avatar's id (`Profile.avatar`, `state/profiles.ts` › `AVATAR_IDS`). Avatars saved by earlier
builds map on load, without a prompt (`migrateProfile`):

- the numbered images (1-84, four categories: six each, then fifteen each): the same category at the same place,
  modulo six (animals → animals, media → media, nature → nature); a character, which has no category now, the avatar
  at that place among all 18;
- the emoji of the first builds: first to the numbered image they had become, then as above;
- anything else: no avatar (the name's initial).
