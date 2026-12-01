// Default target of '#app-plugins/ui', '#app-plugins/worker' and '#monktv-preset' (package.json "imports").
// A build must alias these specifiers per target; if it does not, any use of the placeholder throws (import itself
// does not, so plain-Node imports and tests that never touch the registry keep working).
const fail = (what) => {
  throw new Error(`${what}: '#app-plugins/*' / '#monktv-preset' resolved to the placeholder. Alias it per target in the bundler (DESIGN §5.9).`);
};
const missing = (name) =>
  new Proxy(
    {},
    {
      get: (_t, p) => (p === 'then' ? undefined : fail(`${name}.${String(p)}`)),
      has: () => fail(name),
      ownKeys: () => fail(name),
    },
  );

export default missing('default');
export const caps = missing('caps');
export const engines = missing('engines');
export const engineOrder = missing('engineOrder');
