// What candidates say of their video (names, Xtream ffprobe info, Jellyfin media sources), their chips and their order.
import { describe, expect, it } from 'vitest';
import { best, chipsOf, described, fromMediaSource, fromProbe, fromText } from '../src/core/media';
import type { Candidate } from '../src/types';

describe('fromText', () => {
  it('reads an add-on release line as ARVIO does', () => {
    expect(fromText('Torrentio 4k HDR DV\nThe.Film.2160p.BluRay.REMUX.HEVC.DDP5.1.Atmos.ITA.ENG 💾 12,3 GB')).toEqual({
      resolution: 2160,
      release: 'REMUX',
      videoCodec: 'HEVC',
      hdr: 'DV',
      audio: 'Atmos',
      channels: 6,
      languages: ['ITA', 'ENG'],
      sizeBytes: 12.3e9,
    });
  });

  it('reads IPTV names: a language prefix, FHD, SUB ITA as subtitles', () => {
    expect(fromText('IT| Dune Part Two (2024) FHD SUB ITA')).toEqual({
      resolution: 1080,
      languages: ['ITA'],
      subtitles: ['ITA'],
    });
    expect(fromText('Spider-Man: Brand New Day (2026)')).toEqual({});
    expect(fromText('Film 1080p WEB-DL x264 AAC 2.0 8.5 Mbps')).toMatchObject({
      release: 'WEB-DL',
      videoCodec: 'H264',
      audio: 'AAC',
      channels: 2,
      bitrate: 8500,
    });
  });
});

describe('metadata', () => {
  it('reads an Xtream ffprobe summary, a cover image apart', () => {
    expect(
      fromProbe({
        video: { codec_name: 'hevc', width: 3840, height: 1600, color_transfer: 'smpte2084' },
        audio: { codec_name: 'eac3', channels: 6, tags: { language: 'ita' } },
        bitrate: '19200',
      }),
    ).toEqual({
      resolution: 2160,
      videoCodec: 'HEVC',
      hdr: 'HDR10',
      audio: 'EAC3',
      channels: 6,
      languages: ['ITA'],
      bitrate: 19200,
    });
    expect(fromProbe({ video: { codec_name: 'png', width: 600, height: 900 } })).toEqual({});
    expect(fromProbe([])).toEqual({});
  });

  it('reads a Jellyfin media source', () => {
    expect(
      fromMediaSource({
        Container: 'mkv',
        Size: 4.2e9,
        Bitrate: 8_000_000,
        MediaStreams: [
          { Type: 'Video', Codec: 'hevc', Width: 1920, Height: 800, VideoRangeType: 'DOVIWithHDR10' },
          { Type: 'Audio', Codec: 'truehd', Channels: 8, Language: 'eng', Profile: 'Dolby TrueHD + Dolby Atmos' },
          { Type: 'Audio', Codec: 'ac3', Channels: 6, Language: 'ita', IsDefault: false },
          { Type: 'Subtitle', Language: 'ita' },
        ],
      }),
    ).toEqual({
      resolution: 1080,
      videoCodec: 'HEVC',
      hdr: 'DV',
      audio: 'Atmos',
      channels: 8,
      languages: ['ENG', 'ITA'],
      subtitles: ['ITA'],
      sizeBytes: 4.2e9,
      bitrate: 8000,
      container: 'MKV',
    });
    expect(fromMediaSource({ Container: 'mov,mp4,m4a,3gp,3g2,mj2' }).container).toBe('MP4');
  });
});

describe('chips and order', () => {
  it('draws chips in one fixed order; metadata wins over the name', () => {
    const c = described(
      { key: 'm:1.mkv', label: 'Film 1080p', sure: true } as Candidate,
      fromText('Film 1080p'),
      { container: 'MKV' },
      { resolution: 2160, hdr: 'HDR10', videoCodec: 'HEVC', audio: 'EAC3', channels: 6, languages: ['ITA', 'ENG'] },
      { sizeBytes: 12.34e9, bitrate: 19200 },
    );
    expect(c.tags).toEqual(['4K', 'HDR10', 'HEVC', 'EAC3 5.1', 'ITA ENG', 'MKV', '12.3 GB', '19.2 Mbps']);
    expect(chipsOf({ languages: ['ITA', 'ENG', 'FRE', 'GER', 'SPA'] })).toEqual(['ITA ENG FRE +2']);
  });

  it('puts sure, then resolution, release and size first, the provider order last', () => {
    const c = (key: string, more: Partial<Candidate> = {}): Candidate => ({ key, label: key, sure: true, ...more });
    const list = [
      c('unknown'),
      c('sd', { resolution: 480 }),
      c('possible-4k', { sure: false, resolution: 2160 }),
      c('1080-web', { resolution: 1080, release: 'WEB-DL' }),
      c('1080-remux', { resolution: 1080, release: 'REMUX' }),
      c('4k-small', { resolution: 2160, sizeBytes: 5e9 }),
      c('4k-big', { resolution: 2160, sizeBytes: 50e9 }),
      c('1080-cam', { resolution: 1080, release: 'CAM' }),
      c('1080-plain', { resolution: 1080 }),
      c('1080-plain-2', { resolution: 1080 }),
    ];
    expect(best(list).map((x) => x.key)).toEqual([
      '4k-big',
      '4k-small',
      '1080-remux',
      '1080-web',
      '1080-plain',
      '1080-plain-2',
      '1080-cam',
      'sd',
      'unknown',
      'possible-4k',
    ]);
  });
});
