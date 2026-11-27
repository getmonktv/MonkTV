#!/usr/bin/env bash
# Generates test streams into player-lab/test-streams (gitignored). Requires ffmpeg (tested with Homebrew ffmpeg 8.x).
# Live HLS and live TS are produced at request time by tests/server.mjs from these files.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${OUT:-$HERE/../../../test-streams}"
mkdir -p "$OUT"
cd "$OUT"
FF="ffmpeg -hide_banner -loglevel error -y"
DUR=${DUR:-20}
SRC_V="testsrc2=size=640x360:rate=25:duration=$DUR"
# Two distinct tones so the two audio renditions differ (eng 440 Hz, ita 660 Hz).
TONE_A="sine=frequency=440:sample_rate=48000:duration=$DUR"
TONE_B="sine=frequency=660:sample_rate=48000:duration=$DUR"
X264="-c:v libx264 -preset veryfast -profile:v main -pix_fmt yuv420p -g 50 -keyint_min 50 -sc_threshold 0"

echo "mp4 h264/aac";   $FF -f lavfi -i "$SRC_V" -f lavfi -i "$TONE_A" $X264 -c:a aac -b:a 96k -movflags +faststart mp4_h264_aac.mp4
echo "webm vp9/opus";  $FF -f lavfi -i "$SRC_V" -f lavfi -i "$TONE_A" -c:v libvpx-vp9 -b:v 600k -deadline realtime -cpu-used 8 -c:a libopus webm_vp9_opus.webm
echo "mp4 h264/ac3";   $FF -f lavfi -i "$SRC_V" -f lavfi -i "$TONE_A" $X264 -c:a ac3 -b:a 192k mp4_h264_ac3.mp4
echo "ts h264/aac";    $FF -i mp4_h264_aac.mp4 -c copy -f mpegts ts_h264_aac.ts

echo "hls ts, 2 audio renditions"
rm -rf hls_ts && mkdir -p hls_ts
$FF -f lavfi -i "$SRC_V" -f lavfi -i "$TONE_A" -f lavfi -i "$TONE_B" \
  -map 0:v -map 1:a -map 2:a $X264 -b:v 800k -c:a aac -b:a 96k \
  -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_filename 'hls_ts/%v_%03d.ts' \
  -master_pl_name master.m3u8 -var_stream_map "v:0,agroup:aud a:0,agroup:aud,language:eng,name:English,default:yes a:1,agroup:aud,language:ita,name:Italiano" \
  hls_ts/%v.m3u8

echo "hls fmp4 h264/aac"
rm -rf hls_fmp4 && mkdir -p hls_fmp4
$FF -i mp4_h264_aac.mp4 -c copy -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_type fmp4 \
  -hls_fmp4_init_filename init.mp4 -hls_segment_filename 'hls_fmp4/seg_%03d.m4s' -master_pl_name master.m3u8 hls_fmp4/index.m3u8

echo "hls fmp4 vp9/opus"
rm -rf hls_vp9 && mkdir -p hls_vp9
$FF -i webm_vp9_opus.webm -c copy -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_type fmp4 \
  -hls_fmp4_init_filename init.mp4 -hls_segment_filename 'hls_vp9/seg_%03d.m4s' -master_pl_name master.m3u8 hls_vp9/index.m3u8 || echo "  (skipped: muxer refused vp9/opus in fmp4 hls)"

echo "hls with EXT-X-DISCONTINUITY"
rm -rf hls_disc && mkdir -p hls_disc
$FF -i mp4_h264_aac.mp4 -t 8 -c copy -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_filename 'hls_disc/a_%03d.ts' hls_disc/a.m3u8
$FF -f lavfi -i "testsrc=size=640x360:rate=25:duration=8" -f lavfi -i "$TONE_B" -t 8 $X264 -c:a aac -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_filename 'hls_disc/b_%03d.ts' hls_disc/b.m3u8
{ grep -v -E '^#EXT-X-ENDLIST' hls_disc/a.m3u8; echo '#EXT-X-DISCONTINUITY'; grep -E '^(#EXTINF|b_)' hls_disc/b.m3u8; echo '#EXT-X-ENDLIST'; } > hls_disc/index.m3u8

echo "dash h264/aac"
rm -rf dash_h264 && mkdir -p dash_h264
$FF -i mp4_h264_aac.mp4 -map 0:v -map 0:a -c copy -f dash -seg_duration 2 -use_template 1 -use_timeline 0 dash_h264/manifest.mpd

echo "dash vp9/opus"
rm -rf dash_vp9 && mkdir -p dash_vp9
$FF -i webm_vp9_opus.webm -map 0:v -map 0:a -c copy -f dash -seg_duration 2 -dash_segment_type webm -use_template 1 -use_timeline 0 dash_vp9/manifest.mpd || echo "  (skipped dash vp9)"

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
cat > not-media.html <<'HTML'
<!doctype html><html><body>Please log in</body></html>
HTML



echo "hls muxed ts source for the live sliding window (served by tests/server.mjs)"
rm -rf hls_live_src && mkdir -p hls_live_src
$FF -i mp4_h264_aac.mp4 -c copy -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_filename 'hls_live_src/s_%03d.ts' hls_live_src/index.m3u8
echo "done -> $OUT"
