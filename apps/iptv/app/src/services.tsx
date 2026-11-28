// AppServices context (DESIGN §5.18). The shell provides it once at the root; screens read it with useServices().
import { createContext, useContext } from 'react';
import type { AppServices } from './contracts';

export const ServicesContext = createContext<AppServices | null>(null);
ServicesContext.displayName = 'ServicesContext';

/** The app's services. Throws when used outside <ServicesContext.Provider>, so a missing provider fails loudly. */
export function useServices(): AppServices {
  const s = useContext(ServicesContext);
  if (!s) throw new Error('useServices() needs <ServicesContext.Provider value={services}> above it');
  return s;
}
