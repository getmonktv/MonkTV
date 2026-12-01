// The data host runs on this thread: a resolver's request goes through the host's own router, so it shares the lanes,
// cooldowns and account meter of the sync (one request at a time on an account with one connection).
import type { HttpRouter } from '@monktv/source-core';

let router: HttpRouter | undefined;
export const shareRouter = (r: HttpRouter): void => { router = r; };
export const sharedRouter = (): HttpRouter | undefined => router;
