#!/usr/bin/env bash
# Generates the test media into test-streams/ (gitignored). Requires ffmpeg (tested with Homebrew ffmpeg 8.x).
# The mocks (tests/*-mock) serve these files; the IPTV mock loops them into live TS and a live HLS window.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${OUT:-$HERE/../test-streams}"
mkdir -p "$OUT"
cd "$OUT"
FF="ffmpeg -hide_banner -loglevel error -y"
DUR=${DUR:-20}
SRC_V="testsrc2=size=640x360:rate=25:duration=$DUR"
TONE="sine=frequency=440:sample_rate=48000:duration=$DUR"
X264="-c:v libx264 -preset veryfast -profile:v main -pix_fmt yuv420p -g 50 -keyint_min 50 -sc_threshold 0"

echo "mp4 h264/aac";   $FF -f lavfi -i "$SRC_V" -f lavfi -i "$TONE" $X264 -c:a aac -b:a 96k -movflags +faststart mp4_h264_aac.mp4
echo "webm vp9/opus";  $FF -f lavfi -i "$SRC_V" -f lavfi -i "$TONE" -c:v libvpx-vp9 -b:v 600k -deadline realtime -cpu-used 8 -c:a libopus webm_vp9_opus.webm
echo "ts h264/aac";    $FF -i mp4_h264_aac.mp4 -c copy -f mpegts ts_h264_aac.ts
echo "flv h264/aac";   $FF -i mp4_h264_aac.mp4 -c copy -f flv flv_h264_aac.flv

echo "hls ts segments for the live window"
rm -rf hls_live_src && mkdir -p hls_live_src
$FF -i mp4_h264_aac.mp4 -c copy -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_filename 'hls_live_src/s_%03d.ts' hls_live_src/index.m3u8

echo "hls ts VOD with two audio renditions (EXT-X-MEDIA: English, Italiano)"
rm -rf hls_ts && mkdir -p hls_ts
$FF -f lavfi -i "$SRC_V" -f lavfi -i "$TONE" -f lavfi -i "sine=frequency=660:sample_rate=48000:duration=$DUR" \
  -map 0:v -map 1:a -map 2:a $X264 -c:a aac -ac 1 -b:a 64k \
  -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_filename 'hls_ts/%v_%03d.ts' -master_pl_name master.m3u8 \
  -var_stream_map 'v:0,agroup:aud a:0,agroup:aud,language:eng,name:English,default:yes a:1,agroup:aud,language:ita,name:Italiano' \
  'hls_ts/%v.m3u8'

echo "subtitles"
cat > subs.vtt <<'VTT'
WEBVTT

00:00:01.000 --> 00:00:04.000
First cue

00:00:05.000 --> 00:00:08.000
Second cue
VTT
cat > subs.srt <<'SRT'
1
00:00:01,000 --> 00:00:04,000
First cue

2
00:00:05,000 --> 00:00:08,000
Second cue
SRT
echo "done -> $OUT"
