// Types shared by a platform seam and its .native file (inside x.native.ts, './x' is the native file itself).
export interface LifecycleHandlers { hidden(): void; shown(): void; relaunch?(params: unknown): void }
export interface ScreenKeyEvent { keyCode?: number; key?: string; repeat?: boolean }
export interface ScreenKeyListener { /** True = used. */ down?(e: ScreenKeyEvent): boolean; up?(e: ScreenKeyEvent): void }
