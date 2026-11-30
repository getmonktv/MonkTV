// Room for what the system draws over the app. Nothing on the web and on TVs (SafeArea.native.tsx).
import type { ReactElement, ReactNode } from 'react';

export function SafeArea({ children }: { children: ReactNode }): ReactElement { return <>{children}</>; }
