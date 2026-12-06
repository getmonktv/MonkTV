// The README's examples, typechecked by `pnpm check` (tests/readmes.test.ts keeps them equal to the README).
import { platform } from '@monktv/platform';
import { browser, controls, playback, support } from '@monktv/player';
import { StreamError } from '@monktv/player/types';
import type { PlaybackState } from '@monktv/player/types';

// Open a stream. The player closes the one before and waits for its close, then calls `resolve`: build the URL there.
export async function watch(): Promise<void> {
  if (support('hls') === 'no') return; // static: no request
  const result = await playback.open(async (signal) => {
    const res = await platform.fetch('https://example.com/api/link', { signal }); // e.g. a one-time link
    if (res.status === 404) throw new StreamError('not-found', 'Gone from the server.', 404);
    return { url: (await res.json()).url, format: 'hls', live: true };
  });
  if (result.ok) return; // the first media answer matched the format
  if ('superseded' in result) return; // a newer open or a close won
  console.log(result.failure.reason, result.failure.detail, browser ? result.failure.browser : undefined);
}

// Follow its state; change what the engine can change while it plays.
export function follow(): () => void {
  const off = playback.subscribe((s: PlaybackState) => console.log(s.status, s.position, s.audio.length));
  playback.setPreferences({ audio: ['it', 'en'], text: 'off' });
  if (controls.speed) playback.adjust({ speed: 1.5 });
  return off;
}

// Close it: resolves once the engine confirmed the close (the server may still count it a few seconds).
export const stop = (): Promise<void> => playback.close();
