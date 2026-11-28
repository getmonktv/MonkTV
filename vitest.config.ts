import { defineConfig } from 'vitest/config';
export default defineConfig({
  // Shared app code imports 'react-native'; on web/TV and in tests that is react-native-web (DESIGN §5.1).
  resolve: { alias: { 'react-native': 'react-native-web' } },
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'apps/iptv/app/src/**/*.test.{ts,tsx}',
      'fixtures/iptv/test/**/*.test.ts',
      'tests/iptv-mock/test/**/*.test.ts',
    ],
    environment: 'node',
    typecheck: { enabled: true, include: ['packages/*/test/**/*.test-d.ts'], tsconfig: './tsconfig.typetest.json' },
  },
});
