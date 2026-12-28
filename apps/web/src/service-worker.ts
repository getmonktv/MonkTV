// The web app opens without a network, for what the browser downloaded: this keeps the build's own files. The page is
// asked to the server first, so a new version shows at once; its hashed files never change. Nothing else passes here:
// catalogs, sources and streams go straight to the network. Alone in its file: vite.config.ts writes it as `sw.js`
// with the build's files in it.
declare const __FILES__: readonly string[];
/** Changes with the files. */
declare const __BUILD__: string;

interface Waiting extends Event {
  waitUntil(p: Promise<unknown>): void;
}
interface Fetching extends Event {
  readonly request: Request;
  respondWith(r: Promise<Response>): void;
}
const PREFIX = 'monktv-';
const NAME = PREFIX + __BUILD__;
const files = new Set(__FILES__.map((f) => new URL(f, location.href).href));
const page = new URL('./', location.href).href;

self.addEventListener('install', (e) => {
  (e as Waiting).waitUntil(caches.open(NAME).then((c) => c.addAll([page, ...files])));
});
self.addEventListener('activate', (e) => {
  (e as Waiting).waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((n) => n !== NAME && n.startsWith(PREFIX)).map((n) => caches.delete(n))),
      ),
  );
});
self.addEventListener('fetch', (e) => {
  const { request, respondWith } = e as Fetching;
  const answer = (r: Promise<Response>): void => respondWith.call(e, r);
  // `Vary: Origin` on a static file: a script asks with an Origin, the install did not.
  const kept = (url: string): Promise<Response | undefined> =>
    caches.open(NAME).then((c) => c.match(url, { ignoreVary: true }));
  if (request.mode === 'navigate' && request.url.split(/[?#]/)[0] === page)
    answer(fetch(request).catch(async () => (await kept(page)) ?? Response.error()));
  else if (files.has(request.url)) answer(kept(request.url).then((r) => r ?? fetch(request)));
});
