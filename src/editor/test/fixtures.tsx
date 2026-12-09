import { render, type RenderResult } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { makeSignals } from 'stellar-core/engine/__fixtures__/signals';
import { createEditStore } from 'stellar-core/state/editStore';
import type { Project } from 'stellar-core/types/project';
import { createServices, type Services } from '../app/services';
import { ServicesContext } from '../app/servicesContext';
import { EditorScreens } from '../app/EditorScreens';
import { PhoneFrame } from '../app/frame';
import {
  ViewProvider,
  createViewStore,
  type CloseEvent,
  type EditorView,
  type ViewStoreApi,
} from '../app/view';
import { ThemeProvider } from '../theme/ThemeProvider';
import { fakePlayerFactory } from './fakePlayer';

/** Fresh services on an empty in-memory IndexedDB. */
export function testServices(
  indexedDB: IDBFactory = new IDBFactory(),
): Services {
  return createServices({ indexedDB, makePlayer: fakePlayerFactory().make });
}

/** A real saved edit: the engine's auto edit of synthetic clips. */
export function makeProject(
  id: string,
  title: string,
  updatedAt: number,
  extra: Partial<Project> = {},
): Project {
  const edit = createEditStore();
  const clips = [0, 1].map(i =>
    makeSignals({
      uri: `clip://${id}/${i}`,
      durationSec: 30,
      createdAtMs: i,
      motion: t => 0.1 + 0.3 * Math.max(0, Math.sin(t + i)),
    }),
  );
  edit.getState().startNew(clips.map(c => c.uri));
  edit.getState().setSignals(clips);
  const { timeline } = edit.getState();
  if (!timeline) throw new Error('The engine made no timeline.');
  return {
    id,
    title,
    createdAt: updatedAt,
    updatedAt,
    sourceUris: clips.map(c => c.uri),
    preset: 'action',
    timeline,
    ...extra,
  };
}

/**
 * The editor's screens at [view] with [services]; returns the view store and
 * the close events too. `phone` lays them out as on a phone.
 */
export function renderApp(
  view: EditorView,
  services: Services = testServices(),
  { phone = false }: { phone?: boolean } = {},
): RenderResult & { views: ViewStoreApi; closes: CloseEvent[] } {
  const views = createViewStore(view);
  const closes: CloseEvent[] = [];
  const result = render(
    <ServicesContext.Provider value={services}>
      <ThemeProvider>
        <PhoneFrame phone={phone}>
          <ViewProvider store={views} onClose={event => closes.push(event)}>
            <EditorScreens />
          </ViewProvider>
        </PhoneFrame>
      </ThemeProvider>
    </ServicesContext.Provider>,
  );
  return { ...result, views, closes };
}
