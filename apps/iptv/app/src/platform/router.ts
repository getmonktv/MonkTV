// The data layer's HTTP router, for resolvers that ask a portal for a link. On the web it is in the worker, and no
// plugin of those builds needs it here (router.native.ts).
import type { HttpRouter } from '@monktv/source-core';

export const sharedRouter = (): HttpRouter | undefined => undefined;
