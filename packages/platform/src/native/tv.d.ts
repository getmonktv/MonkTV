// Metro picks tv.android.ts or tv.ios.ts, and only in TV builds (index.ts); TypeScript sees what both export.
import type { Launcher, PhoneInput, Speech } from '../types';
export declare const launcher: Launcher | undefined;
export declare const phoneInput: PhoneInput | undefined;
export declare const speech: Speech | undefined;
export declare const pickPhoto: ((side: number) => Promise<string | undefined>) | undefined;
