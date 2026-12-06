// The README's examples, typechecked by `pnpm check` (tests/readmes.test.ts keeps them equal to the README).
import { lru, platform as current } from '@monktv/platform';
import type { KeyEvent, Platform } from '@monktv/platform/types';

// Typed by the contract, so optional features read as optional whatever the build.
export const platform: Platform = current;

// Storage: kv for data (JSON or a Uint8Array), secrets for credentials (the Keychain, the Keystore…).
export async function remember(): Promise<number> {
  const opened = ((await platform.kv.get<number>('app:opened')) ?? 0) + 1;
  await platform.kv.set('app:opened', opened);
  await platform.secrets.set('source:example', 'a password');
  return opened;
}

// Keys: newest handler first; true consumes the key. Returns the unsubscribe.
export const offKeys = platform.onKey((e: KeyEvent) => {
  if (e.type !== 'down' || e.key !== 'back') return;
  console.log('Back');
  return true;
});

// What the device is and has: data, never a platform name.
export function describe(): string {
  const touch = platform.useGestures ? 'touch' : 'keys';
  return `${platform.isTV ? 'TV' : 'screen'}, ${touch}, ${platform.lowEnd ? 'slow: no animations' : 'animated'}`;
}

// A feature some builds lack is undefined there: show its control only where it exists.
export async function photo(): Promise<string | undefined> {
  if (!platform.pickPhoto) return undefined; // Apple TV, Tizen, webOS, VIDAA, Vega
  return platform.pickPhoto(256); // a JPEG data URL of the centre square, or undefined when cancelled
}

// The one bounded cache: by count or weight, optional expiry.
export const posters = lru<string, string>(300, { ttl: 30 * 60_000 });
