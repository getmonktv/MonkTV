# @tuo/source-m3u

Streaming M3U / M3U_plus source plugin for @tuo/source-core.

Status: **skeleton** (w0-scaffold). Every exported function throws `not implemented: <name>` until its build unit lands.
Contract types are transcribed from `pkg-design/w3/DESIGN.md`.

## Entry points

- `@tuo/source-m3u`
- `@tuo/source-m3u/descriptor`
- `@tuo/source-m3u/resolver` (UI-thread `PlayResolver`; added by w0 per DESIGN §1.2, the unit spec listed only `.` and `./descriptor`)

## Deviations

- Adds a `./resolver` subpath (UI-thread `PlayResolver`): DESIGN §1.2 gives every source plugin one, and the app's UI registry needs the M3U resolver without importing the worker-side root. The w0 unit spec listed only `.` and `./descriptor`.

## Not yet
