import { defineConfig } from 'vitest/config';
export default defineConfig({
  // The web platform renders through 'react-native', which is react-native-web on web/TV and in tests.
  resolve: {
    alias: { 'react-native': 'react-native-web' },
    // Metro's platform files (x.ios.ts beside x.d.ts): a native module's './x' resolves to the iOS one, as tests mock it.
    extensions: ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json', '.ios.ts'],
  },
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
