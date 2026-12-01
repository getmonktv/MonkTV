// Test helpers: the source-core HttpRouter over Node's fetch, recording every request (method, headers) so tests can
// assert simple GETs. Talks only to the local mock (tests/iptv-mock/server.mjs).
import { createHttpRouter } from '@monktv/source-core';
import type { FetchLike, HttpRouter, ResponseLike } from '@monktv/source-core';
import type { MetaContext } from '../src/index';

export interface Recorded { url: string; method?: string; headers?: Record<string, string> }

export function recordingRouter(policy: { retryAfterClampMs?: [number, number] } = {}): { http: HttpRouter; requests: Recorded[] } {
  const requests: Recorded[] = [];
  const fetchLike: FetchLike = async (url, init) => {
    const r: Recorded = { url };
    if (init && init.method) r.method = init.method;
    if (init && init.headers) r.headers = init.headers;
    requests.push(r);
    return (await fetch(url, init as RequestInit)) as unknown as ResponseLike;
  };
  const http = createHttpRouter({ fetch: fetchLike, canSetForbiddenHeaders: false, corsApplies: true },
    { policy: { minSpacingMs: 0, retryAfterClampMs: policy.retryAfterClampMs ?? [0, 2000] } });
  return { http, requests };
}

export const neverAborted = { aborted: false, addEventListener: () => undefined, removeEventListener: () => undefined };

export function metaCtx(http: HttpRouter, baseUrl: string, extra: Partial<MetaContext> = {}): MetaContext {
  return { http, signal: neverAborted, lang: 'it-IT', deviceClass: 'tv', baseUrl, ...extra };
}
