// The app's fetch. Native builds replace this file (fetch.native.ts).
import type { FetchLike } from '@monktv/source-core';

export const appFetch: FetchLike = (url, init) => fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>;
