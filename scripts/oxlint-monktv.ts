// Rules of our own, run by oxlint (jsPlugins in .oxlintrc.json).
import type { Plugin } from '@oxlint/plugins';

export default {
  meta: { name: 'monktv' },
  rules: {
    // Chromium 68 (the TV builds) has no flex gap, and react-native-web passes it through as CSS: space with margins.
    'no-flex-gap': {
      meta: { type: 'problem' },
      create: (context) => ({
        "JSXAttribute[name.name='style'] Property[key.name=/^(gap|rowGap|columnGap)$/]"(node) {
          context.report({ node, message: 'No flex gap: Chromium 68 lacks it. Space with margins.' });
        },
      }),
    },
  },
} satisfies Plugin;
