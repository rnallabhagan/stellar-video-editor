import { createContext, useContext } from 'react';
import type { AdvancedPlugin } from 'stellar-core/types/edition';
import { useStore } from 'zustand';
import type { Services } from './services';

export const ServicesContext = createContext<Services | null>(null);

/** The app's services (stores, storage), from the composition root. */
export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) {
    throw new Error('useServices must be used inside <ServicesContext>.');
  }
  return services;
}

/**
 * The add-on's hooks when Advanced mode shows them, else null: Standard
 * mode hides add-on tools even in editions that bundle it (CLAUDE.md §1
 * "Feature modes").
 */
export function useAddOn(): AdvancedPlugin | null {
  const services = useServices();
  const mode = useStore(services.editingMode, s => s.mode);
  return mode === 'advanced' ? services.advanced : null;
}
