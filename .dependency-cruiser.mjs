// The layers of the shared app (docs/architecture.md). `pnpm lint:arch` fails when an import goes the wrong way.
const APP = '^apps/iptv/app/src';
const TEST = '(\\.test\\.tsx?$|testkit\\.tsx?$|/testing/|/integration/)';
const below = (name, from, to, comment) => ({
  name, comment, severity: 'error',
  from: { path: `${APP}/${from}/`, pathNot: TEST },
  to: { path: `${APP}/${to}/`, pathNot: TEST },
});

export default {
  forbidden: [
    { name: 'no-cycles', comment: 'Files that need each other as they load cannot be understood or tested alone. An import() on demand is fine.', severity: 'error',
      from: {}, to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only', 'dynamic-import'] } } },
    { name: 'no-screen-to-screen', comment: 'A screen never imports another screen. What two screens need goes in features/.', severity: 'error',
      from: { path: `${APP}/screens/([^/]+)/`, pathNot: TEST }, to: { path: `${APP}/screens/`, pathNot: `${APP}/screens/$1/` } },
    below('lib-is-plain', 'lib', '(?!lib/|contracts/)[^/]+', 'lib/ holds plain helpers: it needs nothing but the contracts.'),
    below('contracts-first', 'contracts', '(?!contracts/)[^/]+', 'contracts/ is what the others agree on: it depends on none of them.'),
    below('services-below-features', '(data|platform|player|focus|nav|ui|hooks|settings|addons|content)', '(features|screens|shell)',
      'Data, playback, services and shared UI never know the features, the screens or the shell.'),
    below('features-below-screens', 'features', '(screens|shell)', 'A feature never knows the screens that use it.'),
    below('screens-below-shell', 'screens', 'shell', 'The shell opens the screens, never the other way round.'),
    { name: 'packages-know-no-app', comment: 'The packages work without the app.', severity: 'error', from: { path: '^packages/' }, to: { path: '(^apps/|@monktv-app/)' } },
    { name: 'no-tests-in-the-app', comment: 'Test helpers are never shipped.', severity: 'error',
      from: { path: `${APP}/`, pathNot: TEST }, to: { path: `${APP}.*${TEST}` } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|node_modules)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.base.json' },
    enhancedResolveOptions: { extensions: ['.ts', '.tsx', '.web.ts', '.native.ts', '.native.tsx', '.mjs', '.js'] },
  },
};
