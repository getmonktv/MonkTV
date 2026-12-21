/** Defined by the web shell (apps/web/vite.config.ts): true under the Vite dev server and in the e2e tests' build
 *  (MONKTV_E2E_BUILD=1), where `?look=` and `?phone=1` work (src/web.ts); false in shipped builds; undefined where no
 *  shell defines it (Node tests, native builds). apps/web's tsconfig includes this file. */
declare const __MONKTV_DEV_LOOK__: boolean | undefined;
/** Defined by the web shell: whether the build's engine applies CORS (false in the desktop app, whose shell turns it
 *  off), for the sync worker, which has no target of its own (src/worker.ts); undefined where no shell defines it. */
declare const __MONKTV_CORS__: boolean | undefined;
