import type { ReactElement } from 'react';
import type { ThemeMode } from '../theme/themeMode';
import { ThemeProvider } from '../theme/ThemeProvider';
import { EditorScreens } from './EditorScreens';
import { EditorFrame } from './frame';
import type { Services } from './services';
import { ServicesContext } from './servicesContext';
import { ViewProvider, type CloseEvent, type ViewStoreApi } from './view';

/** The whole editor for one edit: its services, theme, frame and screens. */
export function EditorRoot({
  services,
  views,
  theme,
  onClose,
}: {
  services: Services;
  views: ViewStoreApi;
  theme: ThemeMode;
  onClose: (event: CloseEvent) => void;
}): ReactElement {
  return (
    <ServicesContext.Provider value={services}>
      <ThemeProvider mode={theme}>
        <EditorFrame>
          <ViewProvider store={views} onClose={onClose}>
            <EditorScreens />
          </ViewProvider>
        </EditorFrame>
      </ThemeProvider>
    </ServicesContext.Provider>
  );
}
