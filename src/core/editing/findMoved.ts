import type { MediaEngine } from '../ports/media';
import type { AnalysisService } from '../services/analysis';
import type { EditStoreApi } from '../state/editStore';
import type { HistoryStoreApi } from '../state/historyStore';

/** A video picked again: its new uri and its file name. */
export type FoundFile = { uri: string; name: string };

/**
 * Find files… (Edit video, videos moved since the last visit): each picked
 * file whose name matches a missing video takes its place (Relink, §11:
 * its clips keep their parts), read again for re-scoring. Undo starts
 * over, as after a relink on the phone. Returns how many were found.
 */
export async function relinkByName({
  edit,
  history,
  analysis,
  media,
  picked,
  nameOf,
}: {
  edit: EditStoreApi;
  history: HistoryStoreApi;
  analysis: Pick<AnalysisService, 'analyzeWithCache'>;
  media: Pick<MediaEngine, 'probe'>;
  picked: readonly FoundFile[];
  /** A missing video's file name (null when not known). */
  nameOf: (uri: string) => Promise<string | null>;
}): Promise<number> {
  const key = (name: string): string => name.trim().toLowerCase();
  const byName = new Map(picked.map(p => [key(p.name), p.uri] as const));
  let found = 0;
  for (const from of [...edit.getState().missing]) {
    const name = await nameOf(from);
    const to = name ? byName.get(key(name)) : undefined;
    if (!to) continue;
    const info = await media.probe(to).catch(() => null);
    if (!info) continue;
    const read = await analysis.analyzeWithCache(to).catch(() => null);
    edit.getState().relink(from, to, info.durationSec, read?.signals ?? null);
    found += 1;
  }
  if (found > 0) history.getState().clear();
  return found;
}
