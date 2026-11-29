import type { Plugin } from 'vite';
// plugin-legacy marks its two <script> tags `crossorigin`. A file: page has origin "null", so a CORS-mode script
// load is blocked (Chromium: "blocked by CORS policy", then "System is not defined"). This post-order
// transformIndexHtml hook (documented Vite plugin API) drops the attribute from those two tags only.
// Whether real Tizen/webOS webviews need this is unverified until the spec-17 device gate; tests/e2e/tv-file.spec.ts
// checks it in desktop Chromium.
export const noCrossoriginOnLegacyTags = (): Plugin => ({
  name: 'tv-no-crossorigin-legacy-tags',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler: (html) =>
      html.replace(/<script\b[^>]*\bid="vite-legacy-(?:polyfill|entry)"[^>]*>/g, (tag) => tag.replace(/\s+crossorigin(?:="[^"]*")?/, '')),
  },
});
