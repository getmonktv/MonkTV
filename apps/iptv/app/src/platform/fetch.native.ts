// Expo's fetch: unlike React Native's own, its response body can be read as a stream, so a large catalogue or guide is
// parsed while it arrives and never held whole in memory. The body comes in small pieces with pauses (slices.ts):
// everything that parses it runs on the thread that answers the remote.
import { fetch as expoFetch } from 'expo/fetch';
import type { ByteReaderLike, FetchLike, ResponseLike } from '@monktv/source-core';
import { breathe } from './breathe.native';
import { slicedReader } from './slices';

export const appFetch: FetchLike = async (url, init) => {
  const r = await expoFetch(url, init as Parameters<typeof expoFetch>[1]);
  const body = r.body as unknown as { getReader(): ByteReaderLike } | null;
  const out: ResponseLike = {
    status: r.status, ok: r.ok, url: r.url, redirected: r.redirected, type: r.type, headers: r.headers,
    body: body ? { getReader: () => slicedReader(body.getReader(), breathe) } : null,
    text: () => r.text(), json: () => r.json() as Promise<unknown>, arrayBuffer: () => r.arrayBuffer(),
  };
  return out;
};
