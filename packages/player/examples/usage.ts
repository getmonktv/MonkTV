// The README's examples, typechecked by `pnpm check` (tests/readmes.test.ts keeps them equal to the README).
import { platform } from '@monktv/platform';
import { browser, controls, pip, playback, StreamError, support } from '@monktv/player';
import type { PlaybackState } from '@monktv/player';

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

// Picture in picture where the build has it, straight from the user's press (a browser refuses it after an await).
// Phones and tablets also float by themselves when the user leaves the app while a stream plays; the window's next
// button (Android) plays what setNowPlaying says.
export function togglePip(next?: () => void): void {
  if (!pip) return;
  playback.setNowPlaying(next ? { next } : {});
  void playback
    .pip(!playback.state().pip)
    .then((on) => console.log(on === true ? 'floating' : on ? `refused: ${on.why}` : 'in the app'));
}
