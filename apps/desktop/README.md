# MonkTV desktop

The desktop app for macOS, Windows and Linux: the web app's `desktop` build ([apps/web](../web/README.md)) in a
see-through Qt WebEngine view over libmpv, which draws the video under the page. The page reaches the one player over
Qt WebChannel ([src/Player.h](src/Player.h)); progressive files go through FFmpeg's libavformat
([src/HttpSource.cpp](src/HttpSource.cpp)), its window over the channel's `frame` ([src/Frame.h](src/Frame.h): full screen, and
picture in picture, which turns it small, frameless and on top), add-on install links (`stremio://`) over `links`
([src/Links.h](src/Links.h)), and films kept on the computer over `downloads` ([src/Downloads.h](src/Downloads.h)). One instance at a time; a minimized window closes the stream. It is
not a pnpm package: [CMakeLists.txt](CMakeLists.txt) builds it.

## Build

```sh
apps/desktop/scripts/app.sh <out dir>       # macOS: <out dir>/MonkTV.app for this Mac's macOS or newer, ad-hoc signed
```

[scripts/app.sh](scripts/app.sh) needs Homebrew's `cmake ninja pkgconf mpv qtbase qtdeclarative qtwebengine
qtwebchannel`; it builds the web app, checks it, then the shell, and copies Qt and mpv into the bundle. The release's
is made on macOS 15, to run there too ([mac.yml](../../.github/workflows/mac.yml)). Windows (x64 zip) and Linux
(AppImage): the manual workflow [desktop.yml](../../.github/workflows/desktop.yml). The TMDB key and the
other keys come from the repo-root `.env.local` through the web build (never committed, never printed).

## Docs

Why Qt and how the page meets mpv: [docs/architecture.md](../../docs/architecture.md#devices). macOS and Windows
conventions: [docs/platforms.md](../../docs/platforms.md).
