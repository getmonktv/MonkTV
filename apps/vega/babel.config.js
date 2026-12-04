// The keys of metro.config.js are inlined here, and only these: the rest of process.env stays out of the bundle.
module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    // htmlparser2 (XMLTV guides) re-exports namespaces, which the React Native preset does not transform.
    '@babel/plugin-transform-export-namespace-from',
    [
      'transform-inline-environment-variables',
      {
        include: ['MONKTV_TMDB_KEY', 'MONKTV_TRAKT_CLIENT_ID', 'MONKTV_TRAKT_CLIENT_SECRET', 'MONKTV_SIMKL_CLIENT_ID'],
      },
    ],
  ],
};
