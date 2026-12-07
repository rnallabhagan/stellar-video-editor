import { useCallback, useEffect, useState } from 'react';
import { defaultProjectTitle } from 'stellar-core/utils/projectText';
import { useStore } from 'zustand';
import { useServices } from '../../app/servicesContext';
import { strings } from '../../i18n/en';

/** Making video goes here when saving the new edit failed (it's only in memory). */
export const UNSAVED_ID = 'unsaved';

export type OpenStatus = 'opening' | 'ready' | 'notFound' | 'failed';

export type OpenEdit = {
  status: OpenStatus;
  /** The edit's name (Home's title for it). */
  title: string;
  /**
   * Reads the saved edit again: after the browser gave access to its
   * videos, so their analysis and pictures come back. Saves first if it
   * was changed here, so nothing is lost (Undo starts over, as after a
   * relink on the phone).
   */
  reopen: () => Promise<void>;
};

/**
 * Puts the edit at /edit/:id into the edit store. The one Making video
 * just made is already there; anything else is read from storage with
 * its cached analysis (no re-analysis) and the videos that can't be read
 * listed as missing.
 */
export function useOpenEdit(id: string | undefined): OpenEdit {
  const { edit, history, projectService, projectsStore } = useServices();
  const projectId = useStore(edit, s => s.projectId);
  const createdAt = useStore(edit, s => s.createdAt);
  const hasEdit = useStore(edit, s => s.timeline !== null);
  /** What reading [id] from storage found. */
  const [read, setRead] = useState<{
    id: string;
    status: 'notFound' | 'failed';
  } | null>(null);

  // An unsaved edit counts until its address changes to its new id.
  const here =
    hasEdit &&
    (id === UNSAVED_ID ? true : projectId !== null && projectId === id);
  const status: OpenStatus = here
    ? 'ready'
    : !id || id === UNSAVED_ID
    ? 'notFound'
    : read?.id === id
    ? read.status
    : 'opening';

  useEffect(() => {
    if (status !== 'opening' || !id) return;
    let live = true;
    projectService.openSavedProject(id).then(
      project => {
        if (!live) return;
        if (project) history.getState().clear();
        else setRead({ id, status: 'notFound' });
      },
      () => {
        if (live) setRead({ id, status: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [status, id, history, projectService]);

  const saved = useStore(projectsStore, s =>
    s.recent.find(p => p.id === projectId),
  );
  const title =
    saved?.title ??
    (createdAt === null
      ? strings.pages.editVideo
      : defaultProjectTitle(createdAt));

  const reopen = useCallback(async (): Promise<void> => {
    const savedId = edit.getState().projectId;
    if (!savedId) return;
    if (history.getState().past.length > 0) {
      await projectService.saveCurrentEdit();
    }
    await projectService.openSavedProject(savedId);
    history.getState().clear();
  }, [edit, history, projectService]);

  return { status, title, reopen };
}
