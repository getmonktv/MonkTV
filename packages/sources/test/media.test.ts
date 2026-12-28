// What candidates say of their video (names, Xtream ffprobe info, Jellyfin media sources), their chips and their order.
import { describe, expect, it } from 'vitest';
import {
  best,
  chipsOf,
  qualityOf,
  described,
  fromMediaSource,
  fromProbe,
  fromText,
  releaseFit,
  releaseOf,
  releaseWords,
  setAudioLanguages,
} from '../src/core/media';
import type { Candidate } from '../src/types';

describe('fromText', () => {
  it('reads an add-on release line', () => {
    expect(
      fromText('Example Add-on 4k HDR DV\nThe.Film.2160p.BluRay.REMUX.HEVC.DDP5.1.Atmos.ITA.ENG 💾 12,3 GB'),
    ).toEqual({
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

  it('keeps TrueHD in the name of its Atmos, not that of E-AC-3', () => {
    expect(fromText('The.Film.2160p.BluRay.REMUX.HEVC.TrueHD.7.1.Atmos').audio).toBe('TrueHD Atmos');
    expect(fromText('The.Film.2160p.WEB-DL.DDP5.1.Atmos.H.265').audio).toBe('Atmos');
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
      audio: 'TrueHD Atmos',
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
  it('names a playing picture by its lines, a wide film by its width', () => {
    expect([qualityOf(3840, 1600), qualityOf(1920, 800), qualityOf(1280, 720), qualityOf(720, 576)]).toEqual([
      '4K',
      '1080p',
      '720p',
      'SD',
    ]);
  });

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
  it("puts torrents no one seeds last, then the user's audio language first, then the most seeders", () => {
    const c = (key: string, more: Partial<Candidate> = {}): Candidate => ({ key, label: key, sure: true, ...more });
    const list = [
      c('4k-eng', { resolution: 2160, languages: ['ENG'] }),
      c('4k-unknown', { resolution: 2160 }),
      c('1080-ita-dead', { resolution: 1080, languages: ['ITA'], seeders: 0 }),
      c('1080-ita-few', { resolution: 1080, languages: ['ITA', 'ENG'], seeders: 3, sizeBytes: 9e9 }),
      c('1080-ita-many', { resolution: 1080, languages: ['ITA'], seeders: 300, sizeBytes: 2e9 }),
      c('720-multi', { resolution: 720, languages: ['MULTI'] }),
      c('720-ita-link', { resolution: 720, languages: ['ITA'] }),
    ];
    setAudioLanguages(['it']);
    try {
      expect(best(list).map((x) => x.key)).toEqual([
        '1080-ita-many',
        '1080-ita-few',
        '720-ita-link',
        '4k-unknown',
        '720-multi',
        '4k-eng',
        '1080-ita-dead',
      ]);
    } finally {
      setAudioLanguages([]);
    }
    // No language set: quality alone, as before.
    expect(
      best(list)
        .map((x) => x.key)
        .slice(0, 2),
    ).toEqual(['4k-eng', '4k-unknown']);
  });
});

describe('a release (which subtitle file fits the video)', () => {
  it('reads its cut, group, lines and frame rate from a name, its kind and language off the end', () => {
    expect(releaseOf('Sintel.2010.720p.BluRay.999MB.x264-GROUPB.Sdh.srt')).toEqual({
      type: 'BluRay',
      group: 'GROUPB',
      resolution: 720,
    });
    expect(releaseOf('Sintel.2010.1080p.BluRay.x264-GROUPA-HI')).toEqual({
      type: 'BluRay',
      group: 'GROUPA',
      resolution: 1080,
    });
    expect(releaseOf('Sintel.2010.1080p.BluRay.x264.AAC5.1-[GROUP.X]').group).toBe('GROUP.X');
    // "WEB-DL", "H.264": parts of the name, not a group.
    expect(releaseOf('Sintel.2010.1080p.MA.WEB-DL.DDP5.1.Atmos.H.264 (SDH)')).toEqual({
      type: 'WEB-DL',
      resolution: 1080,
    });
    expect(releaseOf('the.show.s01e01.dvdrip.xvid-groupd.eng')).toEqual({ type: 'DVD', group: 'groupd' });
    expect(releaseOf('The.Film.2024.2160p.WEB.H265-GrpE 23.976fps')).toMatchObject({ type: 'WEB', fps: 23.976 });
    expect(releaseOf('The Film 2024 1080p WEB-DL x264-GROUPC')).toMatchObject({ type: 'WEB-DL', group: 'GROUPC' });
    expect(releaseOf('Sintel.2010')).toEqual({});
    expect(releaseOf(undefined)).toEqual({});
  });

  it('fits by group, then cut, resolution and frame rate; a different cut or frame rate never fits', () => {
    const video = releaseOf('Sintel.2010.1080p.BluRay.x264-GROUPA');
    const fit = (name: string, fps?: number) => releaseFit({ ...releaseOf(name), ...(fps ? { fps } : {}) }, video);
    // Same group and cut: the best; the same cut by another group still fits, less.
    expect(fit('Sintel.2010.1080p.BluRay.x264-GROUPA')).toBeGreaterThan(fit('Sintel.2010.720p.BluRay.x264-GROUPB'));
    expect(fit('Sintel.2010.720p.BluRay.x264-GROUPB')).toBeGreaterThan(0);
    // The same lines among the same cut: better.
    expect(fit('Sintel.2010.1080p.BluRay.x264-GROUPC')).toBeGreaterThan(fit('Sintel.2010.720p.BluRay.x264-GROUPC'));
    // A REMUX is the disc's cut; WEB-DL, WEBRip and WEB are the service's.
    expect(fit('Sintel.2010.2160p.REMUX-GROUPD')).toBeGreaterThan(0);
    expect(releaseFit(releaseOf('Film.WEBRip-A'), releaseOf('Film.WEB-DL-B'))).toBeGreaterThan(0);
    // Another cut, nothing said, or only the lines: no fit.
    expect(fit('Sintel.2010.1080p.WEB-DL.DDP5.1.H.264')).toBe(0);
    expect(fit('Sintel.2010.1080p.HDTV.x264-GROUPA')).toBe(0);
    expect(fit('Sintel.2010')).toBe(0);
    expect(releaseFit(releaseOf('Film.1080p'), releaseOf('Film.1080p'))).toBe(0);
    // Frame rates, where both are known: equal fits better, different never fits.
    const at = (fps: number) =>
      releaseFit({ ...releaseOf('Film.BluRay-A'), fps }, { ...releaseOf('Film.BluRay-A'), fps: 23.976 });
    expect(at(23.976)).toBeGreaterThan(releaseFit(releaseOf('Film.BluRay-A'), releaseOf('Film.BluRay-A')));
    expect(at(25)).toBe(0);
  });

  it('says a release in a few words: its cut, then its group, else its lines', () => {
    expect(releaseWords(releaseOf('Sintel.2010.720p.BluRay.999MB.x264-GROUPB.Sdh'))).toBe('BluRay · GROUPB');
    expect(releaseWords(releaseOf('Sintel.2010.1080p.MA.WEB-DL.DDP5.1.Atmos.H.264'))).toBe('WEB-DL · 1080p');
    expect(releaseWords(releaseOf('Sintel.2010'))).toBe('');
  });
});
