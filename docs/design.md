# Design

How MonkTV looks and behaves, on every screen and platform. Check a screen against this before it ships. The UX
follows ARVIO closely: before designing anything, read how ARVIO does it (`app/src/main/kotlin/com/arflix/tv/ui/`) and
reproduce it in our code, without its name or logo. Do better where it clearly is better; never add extras that stray
from its minimalism. These rules cover what ARVIO leaves open. How each device's ecosystem bends them (back, exit,
long press, haptics, focus, safe areas) is in `docs/platforms.md`: the app feels native on every device.

## Look

- **Dark premium.** Deep navy by default, never pure black (Pure black aside), with soft static glows.
  Near-transparent cards with a 1 px hairline border and a light top edge; large radii. No blur: it is too slow on TVs.
- **Theme families** change colours (dark and light), corners, button shape, glows and glass, only through tokens;
  each keeps this calm look. Light mode uses the accent's darker shade.
- **One accent** (the user's choice) for the primary action, selection, progress and focus. Everything else is the
  family's greys.
- **Card notes.** A title's card says one thing at the bottom left of its art, in a small dark pill: the date of a
  release still to come ("12 mar", with the year when it is not this one; ARVIO's card date), else "No source" when
  none of the user's sources has it. Nothing on Continue watching or channels; an opened TV card has it top left. An
  add-on or a server is asked only about the title the user rests on (a TV card focused at rest, a held card, the
  title page): scrolling never sends a request.
- **Type.** Big bold titles, small muted labels, spaced small capitals for section labels. One line of help at most.
- **Tokens only** (`ui/theme.ts`): no colour, radius or spacing written in a screen.

## Layout

- **Centred.** Single-purpose pages (setup, sign-in, dialogs, empty states, forms on wide screens) sit in a centred
  column with a title on top. Phones use the full width.
- **Content first.** Posters, backdrops and video take the space; chrome stays small and fades while watching.
- **Choices and confirmations are centred dialogs**, as ARVIO (about 230 dialogs, a handful of side panels). A side
  panel only where what is behind it must stay visible: over a playing video (tracks, episodes, sources, the live
  channel list), or the title page's source list.
- **One primary button** per view, on the right of a secondary one on wide screens, full width at the bottom on
  phones. The title page follows ARVIO: Play first, then the other actions; on touch Play and Sources share a row.

## Menu and search

- **Phones**: a bar of four sections, Home, Browse, TV and Library, and Search apart at its end as a round button
  (iOS 26's search tab: the system's own bar on an iPhone; Material 3 on Android; the dock elsewhere). Settings is
  Home's gear. Browse is Movies and Series on one page: a Film | Series switch in its header, a sideways swipe between
  them, each side kept where it was left.
- **Wide screens and TVs**: the rail (or the Cards layout's top bar) unchanged: Search, Home, Movies, Series, TV,
  Library, Settings.
- **One search.** No page has a search of its own. Search starts where it was opened, as a chip under the field that ×
  takes away: Movies or Series (Browse's side), Channels (TV; "Channels · Sport" in a category, a typed number first),
  My library (Library), everything from Home, a title or a person. The scope's results come first, then one row
  "Also in: Series 3 · Channels 2" switches the scope in one tap. Each scope keeps its own recent searches.
- **Pull down to search** (phones): a section's page pulled down from its top opens Search, scoped to it, with the
  device's own overscroll (iOS's rubber band and a tick at the threshold, Android's stretch). Never in the player, a
  sheet or a dialog, and no search field or button at the top of pages. Told once.

## Interaction

- **Filters are chips** (as ARVIO's Discover): one row, a set chip filled and showing its value ("Top rated", not
  "Sort"); a chip with a chevron opens its choices in a centred dialog (a sheet on phones) that stays open, every
  choice applying at once. On a remote the row is one line for Left / Right even where it wraps.
- **Gestures before buttons.** Phones swipe, drag, double-tap and hold; TVs move with the D-pad. No arrow, prev/next
  or page buttons for something a gesture or a key already does (the Guide scrolls in time by finger and by
  Left/Right). The player's transport is the exception, as ARVIO's: a live channel's row has the previous and next
  channel, ±10 s and play/pause, for pointers (the Magic Remote) and remotes without media keys.
- **Told once.** What a user could not guess (a gesture, a held press) is said the first time it is there, once per
  profile: the player's gestures over the first video until a tap, a held press as a hint at the bottom
  (`useHint`, `useHintToast`). A new gesture comes with its hint.
- **Focus** on TV is always visible from the sofa: a thin accent border, a slightly lighter card and a small growth.
  A page's action buttons (the title page's, as ARVIO's) are the exception: an icon alone at rest, and focused (or
  under a mouse) a rounded rectangle filled with the accent, the name beside the icon, 5 % larger, no border.
  In dense lists (the guide, channel and category lists) the focused row is the inverted card, bone with ink text, as
  ARVIO's guide. A list moves only when the focused row is cut off, by that part, gliding unless a key is held.
  Never a jump: the focus moves to the nearest item in the key's direction, and Back always goes one step back.
- **Instant.** A key or a tap answers in the next frame; anything slower shows where it is going (skeleton, the
  pressed state). No fixed waits; nothing heavy while a key is held.
- **A sync says how far it is** (as ARVIO's playlist load, with counts): wherever the app says a source is updating
  (its row in Sources, its page, TV before its channels, a title's Sources while its lists are not stored), one line "Channels 120,345 / 300,000 · 40%" (the total only
  when known; bytes for the guide) over a thin accent bar (`ui/SyncProgress.tsx`).
- **The guide says where it comes from.** A source's page says, in one line, whose guide it uses (the provider's, the
  playlist's, the user's link), how many channels have programmes and until when, or that it has none, or why the
  link failed, with one line on what a guide is. Adding a source never asks for a guide link: the source's own comes
  by itself, a link is an extra below Add. A source with no guide says so on its row, and TV's empty guide leads to
  its guide link.
- **Picture in picture** (as ARVIO's): a button beside Playback (a phone's header, a wide screen's icon row) where the
  build can float the picture, never by itself, never on TVs. It toggles. In the browser the browser's own window,
  with 10 s back, play/pause and 10 s forward (a live channel: play/pause) and the next and previous episodes; on
  desktop the window turns small, above other apps, at the bottom right: only the picture, and under the pointer what
  plays at the top left (the name; a series' season, episode and its name), those buttons, a title's bar (as the full
  window's), back to the full window (also Esc) and stop at the top right; a press on the picture moves it, its
  bottom-right corner sizes it. An episode's end brings the full window back for Up Next.
- **Video is bare.** Trailers and previews show only the picture: never a player's or YouTube's own bars, logos or
  buttons. If a platform cannot, show the still image instead.

## Words

- Short, plain, in the user's language (English and Italian). Say what happened and what to do, never a code.
- Name things the way the user does: "playlist", "source", "profile".
