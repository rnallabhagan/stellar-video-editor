/**
 * Cache key for one clip's analysis (CLAUDE.md §4 rule 2):
 * `uri|size|lastModified|analyzerVersion`.
 *
 * If the file is edited (size/date change) or signal extraction changes
 * (version bump), the key changes and the clip is analyzed again.
 * Unknown size/date are written as "?" — the Photo Picker doesn't always
 * provide them, and picker URIs point at fixed files anyway.
 */
export function analysisKey(
  uri: string,
  sizeBytes: number | null,
  lastModifiedMs: number | null,
  analyzerVersion: number,
): string {
  return [uri, sizeBytes ?? '?', lastModifiedMs ?? '?', analyzerVersion].join(
    '|',
  );
}
