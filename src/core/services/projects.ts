import { frameAt } from '../engine/cover';
import { missingSources } from '../engine/relink';
import type { MediaEngine } from '../ports/media';
import type { ProjectRepository } from '../ports/storage';
import type { EditStoreApi } from '../state/editStore';
import type { ProjectsStoreApi } from '../state/projectsStore';
import type { Project } from '../types/project';
import type { ClipSignals } from '../types/signals';
import type { Timeline } from '../types/timeline';
import { defaultProjectTitle, newProjectId } from '../utils/projectText';
import type { AnalysisService } from './analysis';

export interface ProjectService {
  /**
   * Saves the edit being worked on as a project (new or existing) and
   * refreshes its thumbnail. Returns the saved project, or null if there is
   * nothing to save yet.
   */
  saveCurrentEdit(now?: number): Promise<Project | null>;
  /**
   * Saves in the background. A failed save used to vanish silently (the
   * edit then lived only in memory and was gone after a reload), so it is
   * logged.
   */
  saveCurrentEditQuietly(): Promise<void>;
  /**
   * After a successful export: saves the edit (if it never was) and marks
   * it Exported on Home. Failures are only logged; the video is already
   * saved.
   */
  markCurrentEditExported(now?: number): Promise<void>;
  /**
   * Loads a saved project into the edit store. Signals come from the
   * analysis cache only (no re-analysis); videos missing from it just can't
   * be re-scored. Sources that can't be reached at all are listed as
   * missing, so the editor can offer to pick them again (Relink, §11).
   */
  openSavedProject(id: string): Promise<Project | null>;
}

export type ProjectServiceDeps = {
  media: Pick<MediaEngine, 'getThumbnail'>;
  projects: ProjectRepository;
  analysis: Pick<AnalysisService, 'checkSource'>;
  edit: EditStoreApi;
  projectsStore: ProjectsStoreApi;
  /** Where a failed background save is reported (the app's logger). */
  warn: (message: string, error: unknown) => void;
};

/** Sources checked at once when a saved edit opens. */
const CHECK_AT_ONCE = 3;

export function createProjectService({
  media,
  projects,
  analysis,
  edit,
  projectsStore,
  warn,
}: ProjectServiceDeps): ProjectService {
  /**
   * Frame used for the Recent edits thumbnail: the cover picked on Share,
   * else the middle of the first clip.
   */
  async function thumbnailFor(timeline: Timeline): Promise<string | undefined> {
    const first = timeline.clips[0];
    if (!first) return undefined;
    const cover = timeline.cover
      ? frameAt(timeline.clips, timeline.cover.sec)
      : null;
    const at = cover
      ? { uri: timeline.clips[cover.index].uri, sec: cover.sourceSec }
      : { uri: first.uri, sec: (first.inSec + first.outSec) / 2 };
    try {
      return await media.getThumbnail(at.uri, at.sec);
    } catch {
      return undefined; // Home shows a plain tile instead
    }
  }

  async function saveCurrentEdit(
    now: number = Date.now(),
  ): Promise<Project | null> {
    const s = edit.getState();
    if (!s.timeline) return null;
    const id = s.projectId ?? newProjectId(now);
    const createdAt = s.createdAt ?? now;
    const existing = projectsStore.getState().recent.find(p => p.id === id);
    const project: Project = {
      id,
      title: existing?.title ?? defaultProjectTitle(createdAt),
      createdAt,
      updatedAt: now,
      sourceUris: s.sourceUris,
      preset: s.preset,
      timeline: s.timeline,
      thumbnailUri: await thumbnailFor(s.timeline),
    };
    await projectsStore.getState().upsert(project);
    edit.getState().markSaved(id, createdAt);
    return project;
  }

  /**
   * A saved edit opens at once; its sources are checked here in the
   * background, a few at a time (a cloud-backed video can take many
   * seconds to open). Signals come from the analysis cache only; sources
   * that can't be reached are listed as missing (Relink, §11).
   */
  async function checkSources(project: Project): Promise<void> {
    const uris = project.sourceUris;
    const results: Awaited<ReturnType<AnalysisService['checkSource']>>[] = [];
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < uris.length) {
        const i = next++;
        results[i] = await analysis.checkSource(uris[i]);
      }
    };
    await Promise.all(Array.from({ length: CHECK_AT_ONCE }, worker));
    // The user may have opened another edit meanwhile.
    if (edit.getState().projectId !== project.id) return;
    const signals = results
      .map(r => r.signals)
      .filter((s): s is ClipSignals => s !== null);
    const missing = missingSources(
      uris,
      results.map(r => r.reachable),
    );
    // Plain set: setSignals would re-make the edit and drop the hand edits.
    edit.setState({ signals, missing });
  }

  return {
    saveCurrentEdit,

    saveCurrentEditQuietly() {
      return saveCurrentEdit().then(
        () => undefined,
        (error: unknown) => warn('Saving the edit failed', error),
      );
    },

    async markCurrentEditExported(now = Date.now()) {
      try {
        const id =
          edit.getState().projectId ?? (await saveCurrentEdit(now))?.id;
        if (id) await projectsStore.getState().markExported(id, now);
      } catch (error) {
        warn('Marking the edit exported failed', error);
      }
    },

    async openSavedProject(id) {
      const project = await projects.get(id);
      if (!project) return null;
      edit.getState().openProject(project, [], []);
      checkSources(project).catch(() => undefined);
      return project;
    },
  };
}
