import { describe, expect, it } from 'vitest';
import { cannotPlay, playStrings } from '../src/play/strings';

describe('a format the device could not decode', () => {
  const en = playStrings.en!;
  const it_ = playStrings.it!;

  it('is named by its MIME type, video or audio, in every language', () => {
    expect(cannotPlay(en, 'video/mpeg2')).toBe('This device cannot play MPEG-2 video');
    expect(cannotPlay(en, 'audio/ac4')).toBe('This device cannot play AC-4 audio');
    expect(cannotPlay(en, 'audio/mpeg-L2')).toBe('This device cannot play MP2 audio');
    expect(cannotPlay(it_, 'video/hevc')).toBe('Questo dispositivo non può riprodurre il video HEVC');
    expect(cannotPlay(it_, 'audio/vnd.dts.hd')).toBe('Questo dispositivo non può riprodurre l’audio DTS-HD');
  });

  it('keeps the plain wording for a format it cannot name, or none', () => {
    expect(cannotPlay(en, 'video/x-unknown')).toBeUndefined();
    expect(cannotPlay(en, undefined)).toBeUndefined();
  });
});
