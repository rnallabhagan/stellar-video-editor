import { useState, type ReactElement } from 'react';
import { EditorScreens } from '../temporary/EditorScreens';
import { NavigatorProvider, createMemoryNavigator } from '../temporary/router';
import { ThemeProvider } from '../theme/ThemeProvider';
import type { Services } from './services';
import { ServicesContext } from './servicesContext';

/**
 * The editor's screens for one edit, starting on Making video. Leaving
 * the editor's screens calls [onLeave].
 */
export function EditorRoot({
  services,
  onLeave,
}: {
  services: Services;
  onLeave: () => void;
}): ReactElement {
  const [navigator] = useState(() => createMemoryNavigator('/new/making'));
  return (
    <ServicesContext.Provider value={services}>
      <ThemeProvider>
        <NavigatorProvider navigator={navigator}>
          <EditorScreens onLeave={onLeave} />
        </NavigatorProvider>
      </ThemeProvider>
    </ServicesContext.Provider>
  );
}
