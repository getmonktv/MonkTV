// JavaScript because the Vega CLI (@amazon-devices/kepler-cli-platform 0.22.14) bundles only index.js, service.js or
// task.js; a CLI that accepts index.ts would allow TS. Polyfills first, then the shell (main.ts, typechecked).
import './polyfills';
import './main';
