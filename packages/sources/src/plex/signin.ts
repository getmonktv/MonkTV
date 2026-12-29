// Signing in to Plex: plex.tv gives a code, the user types it on plex.tv/link (or opens the link that holds it) and this
// asks every few seconds whether they have. MonkTV never sees the password.
import { abortError, obj, raceAbort, randomId } from '../core/util';
import { SourceError } from '../types';
import type { CodeSignIn } from '../types';
import { account, servers } from './account';

/** Between two questions, ms. Read on every one, so tests can shorten it. */
export const poll = { ms: 2500 };

export async function codeSignIn(signal: AbortSignal): Promise<CodeSignIn> {
  const client = randomId('monktv-', 16);
  const pin = obj(await account('/pins', client, signal, { post: true }));
  const code = typeof pin.code === 'string' ? pin.code : '';
  if (!code || typeof pin.id !== 'number') throw new SourceError('unreachable', 'Plex gave no code.');
  const until = Date.now() + (Number(pin.expiresIn) || 900) * 1000;
  return {
    code,
    page: 'plex.tv/link',
    // The address Plex's own QR code holds.
    url: `https://www.plex.tv/link/?pin=${encodeURIComponent(code)}`,
    async servers(stop) {
      let token = '';
      while (!token) {
        if (Date.now() >= until) return undefined;
        await raceAbort(new Promise<void>((r) => setTimeout(r, poll.ms)), stop);
        try {
          const now = obj(await account(`/pins/${pin.id}`, client, stop));
          if (typeof now.authToken === 'string') token = now.authToken;
        } catch (e) {
          if (stop.aborted) throw abortError();
          // The code is gone; a network that comes and goes (the phone switched to the browser) is asked again.
          if (e instanceof SourceError && e.reason === 'not-a-source') return undefined;
        }
      }
      return (await servers(client, token, stop)).map((s) => ({
        name: s.name,
        input: { url: 'https://plex.tv', kind: 'plex', plex: { token, client, server: s.id } },
      }));
    },
  };
}
