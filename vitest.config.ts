import { defineConfig } from 'vitest/config';
export default defineConfig({
  // The web platform renders through 'react-native', which is react-native-web on web/TV and in tests.
  resolve: { alias: { 'react-native': 'react-native-web' } },
  test: {
    include: [
      'packages/*/test/**/*.test.{ts,tsx}',
      'packages/*/src/**/*.test.{ts,tsx}',
      'fixtures/iptv/test/**/*.test.ts',
      'tests/iptv-mock/test/**/*.test.ts',
    ],
    environment: 'node',
  },
});
