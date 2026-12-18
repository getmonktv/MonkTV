#!/usr/bin/env bash
# FFmpeg's audio decoders for Media3's FFmpeg extension: ffmpeg.sh <NDK dir> <API level (the app's minSdk)>.
# Downloads one FFmpeg release (checked against its SHA-256) into src/main/jni/ffmpeg and builds it, static, for the
# four ABIs with Media3's own build_ffmpeg.sh: LGPL (no --enable-gpl), only the decoders below. Done once: a build with
# the same release, decoders, level, build script and NDK is kept.
set -euo pipefail
FFMPEG=6.1.7 # Media3 1.8.0 asks for 6.0; 6.1 is the same libraries' major versions, still maintained
SHA256=bda602e66efa78163a8c6d3280b984f75e680d6fe4d521761fa8d72c816e2e08
# What Android devices may lack: MPEG audio (Layer II, broadcast TV's MP2: FFmpeg's mp3 decoder reads every layer),
# AC-3, E-AC-3 (Atmos' core), DTS, TrueHD. Media3's FfmpegLibrary names the decoder it asks for.
DECODERS=(mp3 ac3 eac3 dca truehd)
NDK=${1:?NDK dir}; API=${2:?API level}
MAIN=$(cd "$(dirname "$0")/src/main" && pwd); OUT=$MAIN/jni/ffmpeg
STAMP="$FFMPEG $API ${DECODERS[*]} $(shasum -a 256 < "$MAIN/jni/build_ffmpeg.sh" | cut -c1-16) $(grep Pkg.Revision "$NDK/source.properties")"
[ "$(cat "$OUT/built" 2>/dev/null)" = "$STAMP" ] && exit 0

rm -rf "$OUT" && mkdir -p "$OUT"
# The tarball stays: the source of what the APK holds, given with each release (release.yml).
SRC=$OUT/ffmpeg-$FFMPEG.tar.xz
curl -fsSL "https://ffmpeg.org/releases/ffmpeg-$FFMPEG.tar.xz" -o "$SRC"
echo "$SHA256  $SRC" | shasum -a 256 -c --quiet
tar -xf "$SRC" -C "$OUT" --strip-components 1
HOST=$(ls "$NDK/toolchains/llvm/prebuilt") # darwin-x86_64 (universal) or linux-x86_64
bash "$MAIN/jni/build_ffmpeg.sh" "$MAIN" "$NDK" "$HOST" "$API" "${DECODERS[@]}" > "$OUT/build.log" 2>&1 \
  || { tail -20 "$OUT/build.log"; exit 1; }
# The JNI build puts FFmpeg's root on the include path: on a case-insensitive disk libc++'s <version> is this file.
rm "$OUT/VERSION"
mkdir -p "$OUT/assets/licenses" && cp "$OUT/COPYING.LGPLv2.1" "$OUT/assets/licenses/FFmpeg-LGPL-2.1.txt"
echo "$STAMP" > "$OUT/built"
