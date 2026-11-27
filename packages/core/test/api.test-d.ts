import { describe, expectTypeOf, it } from 'vitest';
import type { AbortSignalLike, CanPlayResult, EngineAdapter, Player, PlayerError, PlayerEvents, PlayerSource, Recovery, SubtitleInput } from '../src/index';
import { PLUGIN_API_VERSION, isKnownCode } from '../src/index';

describe('public API types', () => {
  it('source and subtitles', () => {
    expectTypeOf<PlayerSource['refresh']>().parameter(0).toMatchTypeOf<{ reason: 'auth' | 'gone' | 'reconnect'; signal: AbortSignalLike } | undefined>();
    expectTypeOf<{ url: string; format: 'vtt' }>().toMatchTypeOf<SubtitleInput>();
    expectTypeOf<{ content: string; format: 'vtt' }>().toMatchTypeOf<SubtitleInput>();
    // @ts-expect-error format is required
    const bad: SubtitleInput = { url: 'x' };
    void bad;
  });
  it('errors', () => {
    expectTypeOf<PlayerError['recovery']>().toEqualTypeOf<Recovery>();
    expectTypeOf<PlayerError['phase']>().toEqualTypeOf<'preflight' | 'startup' | 'playback'>();
    expectTypeOf(isKnownCode).returns.toBeBoolean();
  });
  it('player', () => {
    expectTypeOf<Player['load']>().returns.resolves.toBeVoid();
    expectTypeOf<PlayerEvents['sessionEnd']['reason']>().toEqualTypeOf<'ended' | 'stopped' | 'error' | 'replaced' | 'destroyed'>();
    expectTypeOf<CanPlayResult['kindEvidence']>().toMatchTypeOf<string>();
    expectTypeOf<EngineAdapter['supportsRequestFilter']>().toBeBoolean();
    expectTypeOf(PLUGIN_API_VERSION).toEqualTypeOf<1>();
  });
});
