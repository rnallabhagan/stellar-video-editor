import type { ChapterMarker } from '../types/timeline';

/**
 * Chapters (YouTube edits): named markers on the edit, turned into the
 * list a video description takes ("0:00 Intro" lines). Pure.
 */

/** Video sites want chapters at least this long, seconds. */
export const MIN_CHAPTER_SEC = 10;
/** And at least this many of them. */
export const MIN_CHAPTERS = 3;
export const MAX_CHAPTER_NAME = 60;

const round1 = (x: number): number => Math.round(x * 10) / 10;

const byTime = (a: ChapterMarker, b: ChapterMarker): number => a.sec - b.sec;

/** Adds a marker at [sec] (or renames nothing if one is already there). */
export function addMarker(
  markers: readonly ChapterMarker[],
  sec: number,
  id: string,
  name: string,
): ChapterMarker[] {
  const at = Math.max(0, round1(sec));
  if (markers.some(m => Math.abs(m.sec - at) < 0.5)) return [...markers];
  return [
    ...markers,
    { id, sec: at, name: name.slice(0, MAX_CHAPTER_NAME) },
  ].sort(byTime);
}

export function renameMarker(
  markers: readonly ChapterMarker[],
  id: string,
  name: string,
): ChapterMarker[] {
  return markers.map(m =>
    m.id === id ? { ...m, name: name.slice(0, MAX_CHAPTER_NAME) } : m,
  );
}

export function moveMarker(
  markers: readonly ChapterMarker[],
  id: string,
  sec: number,
): ChapterMarker[] {
  return markers
    .map(m => (m.id === id ? { ...m, sec: Math.max(0, round1(sec)) } : m))
    .sort(byTime);
}

export function removeMarker(
  markers: readonly ChapterMarker[],
  id: string,
): ChapterMarker[] {
  return markers.filter(m => m.id !== id);
}

/** Markers kept inside an edit of [lengthSec] (a shorter edit drops the rest). */
export function fitMarkers(
  markers: readonly ChapterMarker[],
  lengthSec: number,
): ChapterMarker[] {
  return markers.filter(m => m.sec < lengthSec);
}

/** "0:00", "4:05", "1:02:03" (whole seconds, rounded down). */
export function chapterStamp(sec: number, hours: boolean): string {
  const s = Math.floor(sec + 1e-6);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return hours
    ? `${h}:${String(m).padStart(2, '0')}:${ss}`
    : `${Math.floor(s / 60)}:${ss}`;
}

export type ChapterProblem = 'tooFew' | 'tooShort';

export type ChapterList = {
  /** One "time name" line per chapter, starting at 0:00. */
  text: string;
  /** Why a video site might not show them as chapters. */
  problems: ChapterProblem[];
};

/**
 * The chapter list for a description. The first chapter always starts at
 * 0:00 (a marker after the start gets an "Intro" chapter before it).
 */
export function chapterList(
  markers: readonly ChapterMarker[],
  lengthSec: number,
  introName: string,
): ChapterList {
  const inside = fitMarkers(markers, lengthSec).sort(byTime);
  const chapters =
    inside.length > 0 && inside[0].sec < 1
      ? [{ ...inside[0], sec: 0 }, ...inside.slice(1)]
      : [{ id: 'intro', sec: 0, name: introName }, ...inside];
  const hours = lengthSec >= 3600;
  const text = chapters
    .map(c => `${chapterStamp(c.sec, hours)} ${c.name.trim() || introName}`)
    .join('\n');
  const problems: ChapterProblem[] = [];
  if (chapters.length < MIN_CHAPTERS) problems.push('tooFew');
  const ends = [...chapters.slice(1).map(c => c.sec), lengthSec];
  if (chapters.some((c, i) => ends[i] - c.sec < MIN_CHAPTER_SEC)) {
    problems.push('tooShort');
  }
  return { text, problems };
}
