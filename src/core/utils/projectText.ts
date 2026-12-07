import type { EditMode, PresetId } from '../types/timeline';

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Default project title from its creation date: "Nov 12 edit". */
export function defaultProjectTitle(createdAt: number): string {
  const d = new Date(createdAt);
  return `${MONTHS[d.getMonth()]} ${d.getDate()} edit`;
}

/** Calendar-day difference, so "yesterday" means the previous date. */
function daysBetween(then: number, now: number): number {
  const startOfDay = (ms: number): number => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  return Math.round((startOfDay(now) - startOfDay(then)) / DAY_MS);
}

/** "today", "yesterday", "2 days ago", "last week", "3 weeks ago", "Nov 2". */
export function relativeDay(then: number, now: number): string {
  const days = daysBetween(then, now);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'last week';
  if (days < 35) return `${Math.floor(days / 7)} weeks ago`;
  const d = new Date(then);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/**
 * Hero eyebrow time: "just now", "5 min ago", "2 h ago" within the last
 * day, then the same words as relativeDay.
 */
export function relativeTime(then: number, now: number): string {
  const minutes = Math.floor((now - then) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return relativeDay(then, now);
}

/** "Nov 18". */
export function shortDate(ms: number): string {
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

/** Saved as a video at least once, or still a draft. */
export function editStatus(exportedAt: number | undefined): string {
  return exportedAt === undefined ? 'Draft' : 'Exported';
}

export const MODE_LABEL: Readonly<Record<EditMode, string>> = {
  reel: 'Highlight reel',
  long: 'Long video',
};

export const PRESET_LABEL: Readonly<Record<PresetId, string>> = {
  action: 'Action',
  people: 'People',
  scenic: 'Scenic',
};

/** Recent-edits meta line: "8 clips · Action · 2 days ago". */
export function projectMeta(
  clipCount: number,
  preset: PresetId,
  updatedAt: number,
  now: number,
): string {
  const clips = `${clipCount} ${clipCount === 1 ? 'clip' : 'clips'}`;
  return `${clips} · ${PRESET_LABEL[preset]} · ${relativeDay(updatedAt, now)}`;
}

/** Longest title kept (Rename); longer ones are cut. */
export const MAX_TITLE_LENGTH = 60;

/**
 * A title as the user typed it, tidied: spaces trimmed and collapsed,
 * cut to MAX_TITLE_LENGTH. null when nothing is left (keep the old one).
 */
export function cleanTitle(input: string): string | null {
  const title = input
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TITLE_LENGTH)
    .trim();
  return title === '' ? null : title;
}

/** Title of a duplicate: "Coast weekend copy" (kept within the limit). */
export function copyTitle(title: string): string {
  const suffix = ' copy';
  return title.slice(0, MAX_TITLE_LENGTH - suffix.length).trimEnd() + suffix;
}

/** Random-enough id for local rows (no crypto needed: not a secret). */
export function newProjectId(now: number = Date.now()): string {
  return `p_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
