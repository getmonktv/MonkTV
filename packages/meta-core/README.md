# @tuo/meta-core

Metadata provider contract, match scoring, merge policy, image sizing and SubtitleProvider contract for @tuo IPTV apps. No DOM.

Status: **skeleton** (w0-scaffold). Every exported function throws `not implemented: <name>` until its build unit lands.
Contract types are transcribed from `pkg-design/w3/DESIGN.md`.

## Entry points

- `@tuo/meta-core`

## Deviations

- Adds `SubtitleProviderEntry` (lazy registry entry, same shape as `MetaProviderEntry`), `ProviderDetail` and `ImageSlot` helper types.

## Not yet
