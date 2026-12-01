# Documents

| Document | What it is |
|---|---|
| [architecture.md](architecture.md) | **Start here.** The parts, the layers and the rules that must hold |
| [player.md](player.md) | The player packages: API, presets, engines, errors |
| [design/iptv-app.md](design/iptv-app.md) | The app's full design. Comments that say "DESIGN §x" mean this file |
| [design/ui-tokens.md](design/ui-tokens.md) | Colours, type and spacing |
| [decisions.md](decisions.md) | Why things are as they are: measurements, bugs found, known limits. Partly in Italian |
| [capabilities/](capabilities/) | What each platform can play. `pnpm gen:caps` makes the player's tables from it |
| [research/](research/) | How other apps do it, libraries, formats. Notes of that time, not kept up to date |
| [reviews/](reviews/) | Reviews of the first design (Italian) |

When the design and the code differ, the code and its tests are right: fix the document in the same change.
