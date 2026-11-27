// Q1: our sources must only use APIs available on the support floor, or feature-detect them.
import compat from 'eslint-plugin-compat';
import tsParser from '@typescript-eslint/parser';

export default [
  {
    files: ['packages/*/src/**/*.ts'],
    languageOptions: { parser: tsParser, ecmaVersion: 2022, sourceType: 'module' },
    // Only compat/compat runs here; inline directives for rules not loaded in this config are ignored.
    linterOptions: { noInlineConfig: false, reportUnusedDisableDirectives: 'off' },
    plugins: { compat },
    settings: { browsers: ['chrome >= 68', 'safari >= 15'], polyfills: [] },
    rules: { 'compat/compat': 'error' },
  },
];
