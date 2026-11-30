// Expo's fetch: unlike React Native's own, its response body can be read as a stream, so a large catalogue or guide is
// parsed while it arrives and never held whole in memory.
import { fetch as expoFetch } from 'expo/fetch';
import type { FetchLike } from '@tuo/source-core';

export const appFetch: FetchLike = (url, init) => expoFetch(url, init as Parameters<typeof expoFetch>[1]) as unknown as ReturnType<FetchLike>;
