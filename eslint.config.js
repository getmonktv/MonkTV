// Q1: our sources must only use APIs available on the support floor, or feature-detect them.
import compat from 'eslint-plugin-compat';
import tsParser from '@typescript-eslint/parser';

const APP = 'apps/iptv/app/src';

export default [
  {
    files: ['packages/*/src/**/*.ts', 'packages/*/src/**/*.tsx'],
    // Native entries run on Hermes, not in a browser.
    ignores: ['packages/*/src/native/**'],
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
    // Only compat/compat runs here; inline directives for rules not loaded in this config are ignored.
    linterOptions: { noInlineConfig: false, reportUnusedDisableDirectives: 'off' },
    plugins: { compat },
    settings: { browsers: ['chrome >= 68', 'safari >= 15'], polyfills: [] },
    rules: { 'compat/compat': 'error' },
  },
  //: shared app code stays Metro-safe (React Native later) and never pulls a sync client into the UI thread.
  {
    files: [`${APP}/**/*.ts`, `${APP}/**/*.tsx`],
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
    linterOptions: { noInlineConfig: false, reportUnusedDisableDirectives: 'off' },
    plugins: { compat },
    settings: { browsers: ['chrome >= 68', 'safari >= 15'], polyfills: [] },
    rules: {
      'compat/compat': 'error',
      'no-restricted-imports': ['error', {
        paths: [{ name: 'react-dom', message: 'Shared app code renders through react-native(-web); react-dom belongs to apps/iptv/web.' }],
        patterns: [
          { regex: '^react-dom/', message: 'Shared app code renders through react-native(-web); react-dom belongs to apps/iptv/web.' },
          { regex: '^react-native-web(/|$)', message: "Import 'react-native' (aliased per target), never react-native-web or its internals." },
          { regex: '^@monktv/source-(?!core(/|$))[^/]+$', message: 'Source plugin root entries are worker-side: use their /descriptor or /resolver subpath, or #app-plugins/*.' },
          { regex: '^@monktv/source-(?!core(/|$))[^/]+/(?!(descriptor|resolver)$)', message: 'Only the /descriptor and /resolver subpaths of a source plugin may be imported by app code.' },
        ],
      }],
      'no-restricted-globals': ['error',
        { name: 'window', message: 'Use a src/platform seam or a *.web.ts(x) file.' },
        { name: 'document', message: 'Use a src/platform seam or a *.web.ts(x) file.' },
        { name: 'localStorage', message: 'Use a src/platform seam or a *.web.ts(x) file.' },
      ],
    },
  },
  {
    // Web-only files, the platform seams, and tests (never shipped to Metro) may use browser globals.
    files: [`${APP}/**/*.web.ts`, `${APP}/**/*.web.tsx`, `${APP}/platform/**`, `${APP}/**/*.test.ts`, `${APP}/**/*.test.tsx`],
    rules: { 'no-restricted-globals': 'off' },
  },
];
