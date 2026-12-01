#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HERE/../../test-media" && cd "$HERE/../../test-media"
V=(-f lavfi -i testsrc2=size=1280x720:rate=24:duration=20)
A=(-f lavfi -i sine=frequency=440:sample_rate=48000:duration=20)
q=(-hide_banner -loglevel error -y)
X264=(-c:v libx264 -pix_fmt yuv420p)
ff() { echo "-> ${@: -1}"; ffmpeg "${q[@]}" "$@"; }
ff "${V[@]}" "${A[@]}" "${X264[@]}" -c:a aac -movflags +faststart 01_mp4_h264_aac.mp4
ff "${V[@]}" "${A[@]}" "${X264[@]}" -c:a aac 02_mkv_h264_aac.mkv
ff "${V[@]}" "${A[@]}" "${X264[@]}" -c:a ac3 -ac 6 03_mkv_h264_ac3.mkv
ff "${V[@]}" "${A[@]}" "${X264[@]}" -c:a eac3 -ac 6 04_mkv_h264_eac3.mkv
ff "${V[@]}" "${A[@]}" "${X264[@]}" -c:a dca -strict -2 -ac 6 05_mkv_h264_dts.mkv
ff "${V[@]}" "${A[@]}" "${X264[@]}" -c:a truehd -strict -2 -ac 2 06_mkv_h264_truehd.mkv
ff "${V[@]}" "${A[@]}" -c:v libx265 -pix_fmt yuv420p -x265-params log-level=error -c:a aac 07_mkv_hevc_aac.mkv
ff "${V[@]}" "${A[@]}" -c:v libx265 -pix_fmt yuv420p10le -x265-params log-level=error -c:a dca -strict -2 -ac 6 08_mkv_hevc10_dts.mkv
ff "${V[@]}" "${A[@]}" -c:v libvpx-vp9 -b:v 1M -deadline realtime -cpu-used 8 -c:a libopus 09_webm_vp9_opus.webm
ff "${V[@]}" "${A[@]}" -c:v libsvtav1 -preset 12 -c:a libopus 10_mkv_av1_opus.mkv
ff "${V[@]}" "${A[@]}" -c:v libx264 -pix_fmt yuv420p10le -c:a aac 11_mkv_h264hi10p_aac.mkv
ff "${V[@]}" "${A[@]}" -c:v mpeg4 -vtag xvid -q:v 4 -c:a libmp3lame 12_avi_xvid_mp3.avi
ff "${V[@]}" "${A[@]}" "${X264[@]}" -c:a aac -f mpegts 13_ts_h264_aac.ts
ff "${V[@]}" "${A[@]}" -c:v mpeg2video -q:v 4 -c:a mp2 14_ts_mpeg2_mp2.ts
ff "${V[@]}" "${A[@]}" "${X264[@]}" -c:a flac 15_mkv_h264_flac.mkv
ff "${V[@]}" "${A[@]}" -i "$HERE/subs.ass" -map 0:v -map 1:a -map 2:s "${X264[@]}" -c:a aac -c:s ass 16_mkv_h264_aac_ass.mkv
ff "${V[@]}" "${A[@]}" -c:v wmv2 -c:a wmav2 17_wmv_wmv2_wma.wmv
ff "${V[@]}" "${A[@]}" "${X264[@]}" -c:a aac -movflags +faststart 18_mov_h264_aac.mov
ff -f lavfi -i testsrc2=size=1280x720:rate=24:duration=600 -f lavfi -i sine=frequency=440:sample_rate=48000:duration=600 -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a ac3 -ac 6 19_mkv_h264_ac3_10min.mkv

# ---------------------------------------------------------------- round 2 additions (new files only)
# Per-channel probe files: one distinct tone per channel, so a scrambled channel order is detectable.
#   FL 500, FR 700, FC 300, LFE 90, SL 1100, SR 1300 Hz (5.1); 7.1 adds BL 1700, BR 1900 Hz.
# AC-3 / E-AC-3 / DTS / TrueHD cannot encode 7.1 with this ffmpeg; the 7.1 probe uses PCM (as on Blu-ray LPCM).
tones() { # $1 = layout, $2 = "CH:Hz ..." ; prints a filter_complex producing [a]
  local layout=$1; shift; local i=0 src="" ins="" map=""
  for p in "$@"; do
    src+="sine=frequency=${p#*:}:sample_rate=48000:duration=20[t$i];"; ins+="[t$i]"
    map+="${map:+|}$i.0-${p%%:*}"; i=$((i+1))
  done
  echo "${src}${ins}join=inputs=$i:channel_layout=$layout:map=$map[a]"
}
V20=(-f lavfi -i testsrc2=size=1280x720:rate=24:duration=20)
T51=$(tones '5.1(side)' FL:500 FR:700 FC:300 LFE:90 SL:1100 SR:1300)
T51B=$(tones '5.1' FL:500 FR:700 FC:300 LFE:90 BL:1100 BR:1300)
T71=$(tones '7.1' FL:500 FR:700 FC:300 LFE:90 BL:1700 BR:1900 SL:1100 SR:1300)
T20=$(tones stereo FL:500 FR:700)
T10=$(tones mono FC:300)
ffc() { local f=$1; shift; ff "${V20[@]}" -filter_complex "$f" -map 0:v -map '[a]' "$@"; }
ffc "$T51" "${X264[@]}" -c:a ac3 -b:a 448k 20_mkv_h264_ac3_chmap51.mkv
ffc "$T51" "${X264[@]}" -c:a eac3 -b:a 448k 21_mkv_h264_eac3_chmap51.mkv
ffc "$T51" "${X264[@]}" -c:a dca -strict -2 22_mkv_h264_dts_chmap51.mkv
ffc "$T51" "${X264[@]}" -c:a truehd -strict -2 23_mkv_h264_truehd_chmap51.mkv
ffc "$T51B" "${X264[@]}" -c:a pcm_s16le 24_mkv_h264_pcm_chmap51back.mkv
ffc "$T71" "${X264[@]}" -c:a pcm_s16le 25_mkv_h264_pcm_chmap71.mkv
ffc "$T20" "${X264[@]}" -c:a ac3 26_mkv_h264_ac3_chmap20.mkv
ffc "$T10" "${X264[@]}" -c:a ac3 27_mkv_h264_ac3_chmap10.mkv
ffc "$T51" -c:v mpeg4 -vtag xvid -q:v 4 -c:a ac3 -b:a 448k 28_avi_xvid_ac3_chmap51.avi
# Frame-rate / timestamp probes (libav.js path): PAL 25 fps MPEG-2 TS, NTSC 29.97 fps Xvid AVI with B-frames,
# 60 fps Xvid AVI, a variable-frame-rate MPEG-4 Part 2 MKV (30 / 12 / 60 / 20 fps segments, timestamps kept),
# and an H.264 + MP2 TS (DVB style: Mediabunny cannot read MP2, video is MSE-playable -> libav video copy).
A20=(-f lavfi -i sine=frequency=440:sample_rate=48000:duration=20)
ff -f lavfi -i testsrc2=size=720x576:rate=25:duration=20 "${A20[@]}" -c:v mpeg2video -q:v 4 -c:a mp2 -b:a 192k 29_ts_mpeg2_mp2_25fps.ts
ff -f lavfi -i testsrc2=size=1280x720:rate=30000/1001:duration=20 "${A20[@]}" -c:v mpeg4 -vtag xvid -q:v 4 -bf 2 -c:a libmp3lame 30_avi_xvid_mp3_2997fps.avi
ff -f lavfi -i testsrc2=size=1280x720:rate=60:duration=20 "${A20[@]}" -c:v mpeg4 -vtag xvid -q:v 4 -c:a libmp3lame 31_avi_xvid_mp3_60fps.avi
ff -f lavfi -i testsrc2=size=1280x720:rate=60:duration=20 "${A20[@]}" \
  -vf "select='if(lt(t,5),not(mod(n,2)),if(lt(t,10),not(mod(n,5)),if(lt(t,15),1,not(mod(n,3)))))'" -fps_mode vfr \
  -c:v mpeg4 -q:v 4 -c:a libmp3lame 32_mkv_mpeg4_mp3_vfr.mkv
ff -f lavfi -i testsrc2=size=1280x720:rate=25:duration=20 "${A20[@]}" "${X264[@]}" -c:a mp2 -b:a 192k -f mpegts 33_ts_h264_mp2_25fps.ts
# H.264 (with B-frames) + MP3 in AVI at 25 fps: Mediabunny cannot read AVI, the video is MSE-playable -> libav.js
# demux with video copy (33 above is read by Mediabunny, which handles MP2 through its MPEG-audio support).
ff -f lavfi -i testsrc2=size=1280x720:rate=25:duration=20 "${A20[@]}" "${X264[@]}" -c:a libmp3lame 34_avi_h264_mp3_25fps.avi
# Same without B-frames: AVI's missing PTS is then harmless (PTS = DTS) -> libav.js video copy.
ff -f lavfi -i testsrc2=size=1280x720:rate=25:duration=20 "${A20[@]}" "${X264[@]}" -bf 0 -c:a libmp3lame 35_avi_h264nobf_mp3_25fps.avi
# High-bitrate 4K stress file for the MSE byte budget (stream cluster): 60 s 3840x2160 H.264 at ~50 Mbit/s (temporal
# noise defeats compression so the bitrate is real) + 5.1 AC-3 (-> remux+audio-transcode on Chrome, i.e. the MSE path).
ff -f lavfi -i testsrc2=size=3840x2160:rate=24:duration=60 -f lavfi -i sine=frequency=440:sample_rate=48000:duration=60 \
  -vf noise=alls=24:allf=t -c:v libx264 -preset ultrafast -pix_fmt yuv420p -b:v 50M -maxrate 55M -bufsize 50M -g 48 \
  -c:a ac3 -ac 6 -b:a 448k 36_mkv_h264_ac3_4k_50mbps.mkv

# ---------------------------------------------------------------- round 3 additions (subs cluster)
# Subtitle sources are generated into a temp dir (fixtures/media/subs.ass is only read).
# 37: 6-min MKV with an ASS track, one cue every 10 s ("Cue M:SS"), so cues are spread over the whole file
#     (windowed extraction / far-seek test). 38: SRT (S_TEXT/UTF8) in MKV. 39: mov_text (tx3g) in MP4.
SUBTMP=$(mktemp -d)
{ sed -n '1,/^Format: Layer/p' "$HERE/subs.ass"
  for ((i = 0; i < 360; i += 10)); do
    printf 'Dialogue: 0,0:%02d:%02d.00,0:%02d:%02d.00,Default,,0,0,0,,Cue %d:%02d\n' \
      $((i / 60)) $((i % 60)) $(((i + 8) / 60)) $(((i + 8) % 60)) $((i / 60)) $((i % 60))
  done; } > "$SUBTMP/spread.ass"
printf '1\n00:00:01,000 --> 00:00:09,000\nSRT line one\n<i>second line</i>\n\n2\n00:00:10,000 --> 00:00:19,000\nSRT cue two\n' > "$SUBTMP/t.srt"
ff -f lavfi -i testsrc2=size=640x360:rate=24:duration=360 -f lavfi -i sine=frequency=440:sample_rate=48000:duration=360 \
  -i "$SUBTMP/spread.ass" -map 0:v -map 1:a -map 2:s -c:v libx264 -preset veryfast -pix_fmt yuv420p -b:v 1500k \
  -c:a aac -c:s ass 37_mkv_h264_aac_ass_6min.mkv
ff "${V[@]}" "${A[@]}" -i "$SUBTMP/t.srt" -map 0:v -map 1:a -map 2:s "${X264[@]}" -c:a aac -c:s srt 38_mkv_h264_aac_srt.mkv
ff "${V[@]}" "${A[@]}" -i "$SUBTMP/t.srt" -map 0:v -map 1:a -map 2:s "${X264[@]}" -c:a aac -c:s mov_text \
  -movflags +faststart 39_mp4_h264_aac_movtext.mp4
rm -rf "$SUBTMP"
# The index ("moov") at the end, as many providers serve it: a player needs several requests to start it.
ff -i 19_mkv_h264_ac3_10min.mkv -map 0 -c copy 40_mp4_index_at_the_end.mp4
