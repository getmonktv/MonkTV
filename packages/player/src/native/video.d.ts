// Metro picks video.android.ts or video.ios.ts; TypeScript sees this declaration of what both export.
import type { NativeVideo } from './engine';
export declare const video: NativeVideo;
/** The libraries this engine links into the app, each with its licence (Settings › Licences). */
export declare const licences: readonly string[];
