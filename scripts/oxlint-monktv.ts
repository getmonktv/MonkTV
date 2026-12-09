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
    // Only src/play/ opens a stream (the account check, CH± and the source order live there): no other app file takes
    // the player's own `playback`. Screens use play/'s, which has no open or lend.
    'no-playback': {
      meta: { type: 'problem' },
      create: (context) => ({
        "ImportDeclaration[source.value='@monktv/player'] > :matches(ImportSpecifier[imported.name='playback'], ImportNamespaceSpecifier)"(
          node,
        ) {
          context.report({
            node,
            message: 'Only src/play/ opens a stream: import playback from play/ (it has no open).',
          });
        },
      }),
    },
  },
} satisfies Plugin;
