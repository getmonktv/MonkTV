// @monktv/app: the whole app as one component. A shell calls configure() with what it knows at build time, then mounts App.
export { App } from './shell/App';
export { configure, type AppConfig } from './config';
