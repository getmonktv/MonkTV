import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  // The web platform renders through 'react-native', which is react-native-web on web/TV and in tests.
  resolve: {
    // By path: packages without react-native-web of their own (the player's native files) resolve it too.
    alias: { 'react-native': fileURLToPath(new URL('packages/app/node_modules/react-native-web', import.meta.url)) },
    // Metro's platform files (x.ios.ts beside x.d.ts): a native module's './x' resolves to the iOS one, as tests mock it.
    extensions: ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json', '.ios.ts'],
  },
  test: {
    include: [
      'packages/*/test/**/*.test.{ts,tsx}',
      'packages/*/src/**/*.test.{ts,tsx}',
      'fixtures/iptv/test/**/*.test.ts',
      'tests/iptv-mock/test/**/*.test.ts',
      'tests/*.test.ts',
    ],
    environment: 'node',
    setupFiles: ['packages/app/test/languages.ts'],
    // pnpm check runs the tests beside five builds: a test that needs 1 s alone can need more than the default 5 s.
    testTimeout: 30_000,
  },
});
