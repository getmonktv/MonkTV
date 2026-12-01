import { defineConfig } from 'vitest/config';
export default defineConfig({
  // Shared app code imports 'react-native'; on web/TV and in tests that is react-native-web.
  resolve: { alias: { 'react-native': 'react-native-web' } },
  test: {
    include: [
      'packages/*/test/**/*.test.{ts,tsx}',
      'packages/*/src/**/*.test.{ts,tsx}',
      'apps/iptv/app/src/**/*.test.{ts,tsx}',
      'fixtures/iptv/test/**/*.test.ts',
      'tests/iptv-mock/test/**/*.test.ts',
    ],
    environment: 'node',
  },
});
