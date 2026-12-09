import { readFileSync } from 'node:fs';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';

/** An input as the fixture page builds it (see fixtures/page/harness.js). */
/** A song's own fields, for song inputs. */
type SongSpec = { title?: string; artist?: string };

export type InputSpec = (
  | { kind: 'file'; path: string; id?: string }
  | {
      kind: 'url';
      path: string;
      id?: string;
      /** From the other origin (CORS). */
      cdn?: boolean;
      /** Needs a token; the page gets a new one after this many requests. */
      token?: number;
    }
  | {
      kind: 'loader';
      path: string;
      id?: string;
      /** Handed over as a slow Response: about 320 KB/s, or N KB per 100 ms. */
      trickle?: boolean | number;
    }
) &
  SongSpec;

export type HarnessEvent =
  | {
      type: 'close';
      reason: string;
      error: {
        code: string | null;
        message: string;
        inputId: string | null;
      } | null;
    }
  | {
      type: 'error';
      code: string | null;
      message: string;
      inputId: string | null;
    };

export type ExportFacts = {
  fileName: string;
  durationSec: number;
  width: number;
  height: number;
  size: number;
};

export type LogEntry = {
  origin: 'app' | 'cdn';
  file: string;
  range: string | null;
  status: number;
  bytes: number;
  auth: string | null;
};

/** The fixture page's window.harness, as tests see it. */
export type Harness = {
  supported: boolean;
  editor: {
    export(): void;
    requestClose(): Promise<boolean>;
    destroy(): void;
  } | null;
  events: HarnessEvent[];
  exports: ExportFacts[];
  loads: number;
  tokensFetched: number;
  picks: {
    kind: string;
    maxCount: number;
    selectedIds: string[];
    aborted: boolean;
  }[];
  answerPick: ((specs: InputSpec[]) => Promise<void>) | null;
  mount(spec: {
    inputs: InputSpec[];
    config?: Record<string, unknown>;
    /** The page answers Add clips with its own picker (window.harness.answerPick). */
    pickWith?: boolean;
    /** Songs offered from the start (config.music). */
    music?: InputSpec[];
    /** The page answers Music → From your library with its own picker. */
    musicPick?: boolean;
  }): Promise<void>;
  destroy(): void;
};

declare global {
  interface Window {
    harness: Harness;
  }
}

export const VIDEOS = {
  a: { path: '/videos/clip-a.mp4', file: 'clip-a.mp4' },
  b: { path: '/videos/clip-b.mp4', file: 'clip-b.mp4' },
  c: { path: '/videos/clip-c.mov', file: 'clip-c.mov' },
};

export function sizeOf(file: string): number {
  return readFileSync(new URL(`./fixtures/videos/${file}`, import.meta.url))
    .length;
}

/** Problems the page logged (errors, failed requests), for asserting none. */
export function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', error =>
    problems.push(
      `pageerror: ${error.message}${
        process.env.E2E_STACKS ? `\n${error.stack}` : ''
      }`,
    ),
  );
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // MediaPipe's own log lines come through as errors; they aren't.
    if (text.startsWith('INFO:') || text.startsWith('W')) return;
    problems.push(`console: ${text}`);
  });
  return problems;
}

/** Opens the host page and mounts the editor with [inputs]. */
export async function mount(
  page: Page,
  inputs: InputSpec[],
  config: Record<string, unknown> = {},
  host: { pickWith?: boolean; music?: InputSpec[]; musicPick?: boolean } = {},
): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => window.harness !== undefined);
  await page.evaluate(spec => window.harness.mount(spec), {
    inputs,
    config,
    ...host,
  });
}

/** Waits until the edit is made and on screen. */
/**
 * The edit is made and every video is in. The timeline (and Export) shows
 * at once, so wait for Export to turn on, not just to show.
 */
export async function editorReady(page: Page): Promise<void> {
  await expect(
    page.getByRole('button', { name: /^Export/ }).first(),
  ).toBeEnabled({
    timeout: 90_000,
  });
}

export const events = (page: Page): Promise<HarnessEvent[]> =>
  page.evaluate(() => window.harness.events);

type CloseEvent = Extract<HarnessEvent, { type: 'close' }>;
type ErrorEvent = Extract<HarnessEvent, { type: 'error' }>;

export const closes = async (page: Page): Promise<CloseEvent[]> =>
  (await events(page)).filter((e): e is CloseEvent => e.type === 'close');

export const errors = async (page: Page): Promise<ErrorEvent[]> =>
  (await events(page)).filter((e): e is ErrorEvent => e.type === 'error');

/** Exports through the host's export(), as a host's own button would. */
export async function exportVideo(page: Page): Promise<ExportFacts> {
  await page.evaluate(() => window.harness.editor?.export());
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.getByText('Video ready')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Done' }).click();
  await expect
    .poll(async () => (await closes(page)).map(c => c.reason))
    .toEqual(['exported']);
  const exported = await page.evaluate(() => window.harness.exports);
  expect(exported).toHaveLength(1);
  return exported[0];
}

/** What the exported file really holds, read with Mediabunny. */
export async function probeExport(fileName: string): Promise<{
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  size: number;
  hasAudio: boolean;
}> {
  const bytes = readFileSync(
    new URL(`./.output/${fileName.replace(/[^\w.-]/g, '_')}`, import.meta.url),
  );
  const input = new Input({
    source: new BufferSource(bytes),
    formats: ALL_FORMATS,
  });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) throw new Error('The export has no video track.');
    const stats = await video.computePacketStats();
    return {
      durationSec: await input.computeDuration(),
      width: video.displayWidth,
      height: video.displayHeight,
      fps: stats.averagePacketRate,
      size: bytes.length,
      hasAudio: (await input.getPrimaryAudioTrack()) !== null,
    };
  } finally {
    input.dispose();
  }
}

export async function resetLog(request: APIRequestContext): Promise<void> {
  await request.post('/__log/reset');
}

export async function readLog(request: APIRequestContext): Promise<LogEntry[]> {
  return (await (await request.get('/__log')).json()) as LogEntry[];
}

/** Checks the exported file against what the editor said it made. */
export async function expectGoodExport(
  facts: ExportFacts,
  fps = 30,
): Promise<void> {
  const real = await probeExport(facts.fileName);
  expect(real.size).toBe(facts.size);
  expect(Math.abs(real.durationSec - facts.durationSec)).toBeLessThanOrEqual(
    0.1,
  );
  expect(real.width).toBe(facts.width);
  expect(real.height).toBe(facts.height);
  expect(Math.abs(real.fps - fps)).toBeLessThanOrEqual(0.5);
  expect(real.hasAudio).toBe(true);
}
