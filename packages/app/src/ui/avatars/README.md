# Profile avatars

The app's own avatars: 18 friendly brush subjects in the Ink & seal identity (`docs/design.md` › Avatars), drawn for
MonkTV. Each is a subject painted on a tinted disc over its ground, in a 100-unit square, with no filter, mask or stroke:
every rough edge and dry tail is a fixed filled shape, so every device draws the same pixels.

| Category | Avatars (picker order)                        |
| -------- | --------------------------------------------- |
| animals  | cat, dog, rabbit, bird, koi, bear             |
| media    | popcorn, clapper, reel, ticket, tv, star      |
| nature   | bamboo, wave, mountain, blossom, leaf, bonsai |

- Friendly: soft round shapes, eyes closed and smiling (never open, slit or staring), no teeth or claws, no dark
  silhouette with a face. Ask of every new drawing whether a child or a grandmother could find it scary or odd.
- One hand for all: a light paper body (`#FAF5EA`), Ink `#1B1713` brush strokes for its edge and features (tapered,
  dry tails), a soft wash (the ground 30 % towards Ink, or 45 % towards Paper on a dark ground) and pink (paper 38 %
  towards Seal) for cheeks and ears. Seal `#E0432A` only as a small accent: a nose, a tongue, a beak, the koi's
  patches, the popcorn's stripes, the ticket's stamp, the TV's knob, the sail, the mountain's sun, the blossom's
  stamens, the pot's rim.
- The disc is the ground 9 % towards Ink (towards Paper on a dark ground), its rim one brush stroke running dry at its
  end, as the ensō's. Colours are fixed in every theme (avatars are outside the palette). The holder clips the square:
  a rounded square on tiles and in the picker, a circle in the menu.

## Files

- `<id>.svg`: each avatar, to open and review.
- `art.ts`: the same shapes as colours and path data, which `ui/AvatarArt.tsx` draws with react-native-svg.
- Both are written by `scripts/avatars.ts` (`node scripts/avatars.ts`): the subjects are built there from brush
  strokes (a centreline with a pressed width, rough edges from a fixed seed, an optional dry tail of strands), ink
  drops and brushed shapes. Change a drawing there, never in the outputs, and look at it at 160 and 48 px.

## Ids and older avatars

A profile stores its avatar's id (`Profile.avatar`, `state/profiles.ts` › `AVATAR_IDS`). Avatars saved by earlier
builds map on load, without a prompt (`migrateProfile`):

- the numbered images (1-84, four categories: six each, then fifteen each): the same category at the same place,
  modulo six (animals → animals, media → media, nature → nature); a character, which has no category now, the avatar
  at that place among all 18;
- the emoji of the first builds: first to the numbered image they had become, then as above;
- anything else: no avatar (the name's initial).
