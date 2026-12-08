// Legacy TV builds (webOS, Tizen, VIDAA): core-js keeps the engine's own JSON and Array methods where it would replace
// them only for what the app never uses: JSON's source text and rawJSON (Chromium 114), Array subclasses (species,
// Chromium 51). Seen on a webOS 3 set: its JavaScript JSON.parse took 23 of 57 s of script in 90 s of use (every
// network answer and stored list), and its filter made a page of cards seconds long to leave (react-native-web's
// Dimensions drops each card's listener with filter). Array.prototype.sort stays core-js's: V8 sorts stably from 70.
// First in plugin-legacy's polyfill chunk, before any core-js module.
import configurator from 'core-js/configurator';

configurator({
  useNative: [
    'JSON.parse',
    'JSON.stringify',
    'Array.prototype.concat',
    'Array.prototype.filter',
    'Array.prototype.map',
    'Array.prototype.slice',
    'Array.prototype.splice',
  ],
});
