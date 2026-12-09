import { expect, test, type Page } from '@playwright/test';
import {
  VIDEOS,
  type Harness,
  closes,
  editorReady,
  errors,
  expectGoodExport,
  exportVideo,
  mount,
  readLog,
  resetLog,
  sizeOf,
  watchProblems,
} from './helpers';

const files = [VIDEOS.a, VIDEOS.b, VIDEOS.c].map(v => ({
  kind: 'file' as const,
  path: v.path,
}));

test.describe('a host page', () => {
  test('files in, one MP4 out, with no COOP/COEP and the page untouched', async ({
    page,
  }) => {
    const problems = watchProblems(page);
    const response = await page.goto('/');
    expect(response?.headers()['cross-origin-opener-policy']).toBeUndefined();
    expect(response?.headers()['cross-origin-embedder-policy']).toBeUndefined();
    const pageLook = () =>
      page.evaluate(() => ({
        isolated: window.crossOriginIsolated,
        bg: getComputedStyle(document.body).backgroundColor,
        font: getComputedStyle(document.body).fontFamily,
        headStyles: document.head.querySelectorAll('style, link').length,
        htmlAttrs: document.documentElement.getAttributeNames().join(','),
      }));
    const before = await pageLook();
    expect(before.isolated).toBe(false);
    expect(await page.evaluate(() => window.harness.supported)).toBe(true);

    await mount(page, files, { frameRate: 30 });
    await editorReady(page);
    expect(await pageLook()).toEqual(before);

    const facts = await exportVideo(page);
    expect(facts.height).toBe(720);
    await expectGoodExport(facts, 30);
    expect(await errors(page)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('cancelling while the edit is made closes with "cancelled"', async ({
    page,
  }) => {
    // Slow answers keep the editor reading long enough to cancel.
    await mount(page, [
      { kind: 'url', path: `${VIDEOS.a.path}?slow=1500` },
      { kind: 'url', path: `${VIDEOS.b.path}?slow=1500` },
      { kind: 'url', path: `${VIDEOS.c.path}?slow=1500` },
    ]);
    // The timeline is open at once; closing it while the edit is made cancels.
    await expect(
      page.getByRole('group', { name: /^Adding / }).first(),
    ).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Close editor' }).click();
    await expect
      .poll(async () => (await closes(page)).map(c => c.reason))
      .toEqual(['cancelled']);
  });

  test('closing an edit asks to discard it first', async ({ page }) => {
    await mount(page, files.slice(0, 2));
    await editorReady(page);

    const asked = page.evaluate(() => window.harness.editor?.requestClose());
    const discard = page.getByRole('dialog', { name: 'Discard this edit?' });
    await expect(discard).toBeVisible();
    await discard.getByRole('button', { name: 'Keep editing' }).click();
    expect(await asked).toBe(false);
    expect(await closes(page)).toEqual([]);

    const again = page.evaluate(() => window.harness.editor?.requestClose());
    await discard.getByRole('button', { name: 'Discard', exact: true }).click();
    expect(await again).toBe(true);
    expect((await closes(page)).map(c => c.reason)).toEqual(['user']);
  });

  test('mounts and unmounts 5 times, leaving no workers or elements behind', async ({
    page,
  }) => {
    const problems = watchProblems(page);
    await page.goto('/');
    for (let round = 1; round <= 5; round++) {
      await page.evaluate(spec => window.harness.mount(spec), {
        inputs: files.slice(0, 2),
        config: {},
      });
      await editorReady(page);
      expect(page.workers().length).toBeGreaterThan(0);
      await page.evaluate(() => window.harness.destroy());
      await expect
        .poll(() =>
          page.evaluate(
            () => document.getElementById('editor')?.childElementCount,
          ),
        )
        .toBe(0);
      await expect.poll(() => page.workers().length).toBe(0);
    }
    expect(problems).toEqual([]);
  });
});

test.describe('videos by URL', () => {
  test.beforeEach(async ({ request }) => resetLog(request));

  test('streams from another origin with Range + CORS, each byte once', async ({
    page,
    request,
  }) => {
    await mount(page, [
      { kind: 'url', path: VIDEOS.a.path, cdn: true },
      { kind: 'url', path: VIDEOS.b.path, cdn: true },
    ]);
    await editorReady(page);
    const log = (await readLog(request)).filter(e => e.origin === 'cdn');
    expect(log.length).toBeGreaterThan(2);
    for (const entry of log) {
      expect(entry.range).not.toBeNull();
      expect(entry.status).toBe(206);
    }
    for (const video of [VIDEOS.a, VIDEOS.b]) {
      const bytes = log
        .filter(e => e.file === video.file)
        .reduce((sum, e) => sum + e.bytes, 0);
      expect(bytes).toBeLessThanOrEqual(sizeOf(video.file) + 1);
    }
  });

  test('reads a server without Range support whole, once', async ({
    page,
    request,
  }) => {
    await mount(page, [
      { kind: 'url', path: `${VIDEOS.a.path}?no-range` },
      { kind: 'file', path: VIDEOS.b.path },
    ]);
    await editorReady(page);
    const log = (await readLog(request)).filter(
      e => e.file.startsWith(VIDEOS.a.file) && e.origin === 'app',
    );
    // The page's own fetch of clip-b for the File input isn't counted here.
    expect(log.map(e => e.status)).toEqual([200]);
  });

  test('a refused video is reported and the others are edited', async ({
    page,
  }) => {
    await mount(page, [
      { kind: 'url', path: VIDEOS.a.path },
      { kind: 'url', path: `${VIDEOS.b.path}?status=403`, id: 'denied' },
    ]);
    // Its tile stays, failed, with Retry and Remove; Export waits for it.
    const failed = page.getByRole('group', { name: /^Couldn’t read / });
    await expect(failed).toBeVisible({ timeout: 30_000 });
    await failed.getByRole('button', { name: /^Remove / }).click();
    await editorReady(page);
    const reported = await errors(page);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatchObject({
      code: 'E_URI_ACCESS',
      inputId: 'denied',
    });
    expect(reported[0].message).toContain('403');
    expect(reported[0].message).not.toContain('localhost');
    expect(await closes(page)).toEqual([]);
  });

  test('a short-lived token is refreshed through the headers function', async ({
    page,
    request,
  }) => {
    // Tokens work for 4 requests; the page gets a new one after 4 uses.
    await mount(page, [
      { kind: 'url', path: `${VIDEOS.a.path}?token=1`, token: 4 },
      { kind: 'url', path: `${VIDEOS.b.path}?token=1`, token: 4 },
    ]);
    await editorReady(page);
    const log = await readLog(request);
    expect(log.length).toBeGreaterThan(4);
    expect(log.every(e => e.status === 206)).toBe(true);
    expect(new Set(log.map(e => e.auth)).size).toBeGreaterThan(1);
    expect(
      await page.evaluate(() => window.harness.tokensFetched),
    ).toBeGreaterThan(1);
  });
});

test.describe('other inputs', () => {
  test('a loader is called once and its video edited', async ({ page }) => {
    await mount(page, [
      { kind: 'loader', path: VIDEOS.a.path },
      { kind: 'loader', path: VIDEOS.b.path },
    ]);
    await editorReady(page);
    expect(await page.evaluate(() => window.harness.loads)).toBe(2);
  });

  test('a slow download is analysed while it comes in', async ({ page }) => {
    await mount(page, [{ kind: 'loader', path: VIDEOS.c.path, trickle: true }]);
    // The tile shows its analysis while part of the file is still to come.
    const tile = page.getByRole('group', { name: /% downloaded$/ });
    await expect(tile).toBeVisible({ timeout: 15_000 });
    await expect(tile).toContainText(/[1-9]\d?% Analysing/, {
      timeout: 15_000,
    });
    await editorReady(page);
  });

  test('Play works while another video is still coming in; Export waits', async ({
    page,
  }) => {
    await mount(page, [
      files[0],
      { kind: 'loader', path: VIDEOS.c.path, trickle: 8 },
    ]);
    const slow = page.getByRole('group', { name: /^Adding / });
    // The first video is in: Play turns on with the other still on its way.
    const play = page.getByRole('button', { name: 'Play' }).first();
    await expect(play).toBeEnabled({ timeout: 30_000 });
    await expect(slow).toBeVisible();
    await expect(
      page.getByRole('button', { name: /^Export/ }).first(),
    ).toBeDisabled();
    await play.click();
    await expect(
      page.getByRole('button', { name: 'Pause' }).first(),
    ).toBeVisible();
    // The slow one joins; the edit can then be saved.
    await editorReady(page);
    await expect(slow).toHaveCount(0);
  });

  test('file, URL and loader inputs in one edit, exported', async ({
    page,
  }) => {
    await mount(page, [
      { kind: 'file', path: VIDEOS.a.path },
      { kind: 'url', path: VIDEOS.b.path, cdn: true },
      { kind: 'loader', path: VIDEOS.c.path },
    ]);
    await editorReady(page);
    const facts = await exportVideo(page);
    await expectGoodExport(facts);
  });

  test('assets on another origin: workers start through a local shim', async ({
    page,
  }) => {
    const problems = watchProblems(page);
    await mount(page, [files[0], files[1]], {
      assetsUrl: 'http://localhost:4311/stellar/',
    });
    await editorReady(page);
    const urls = page.workers().map(w => w.url());
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every(url => url.startsWith('blob:'))).toBe(true);
    expect(problems).toEqual([]);
  });

  test('assets served without the music: export says so and tells the host', async ({
    page,
  }) => {
    await mount(page, [files[0], files[1]], { assetsUrl: '/no-music/' });
    await editorReady(page);
    await page.evaluate(() => window.harness.editor?.export());
    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(
      dialog.getByText('The music track couldn’t be loaded.', { exact: false }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(
      dialog.getByText(/is a web page, not a music track/),
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Try 720p' })).toHaveCount(
      0,
    );
    const reported = await errors(page);
    expect(reported).toHaveLength(1);
    expect(reported[0].code).toBe('E_ASSETS');
  });
});

test.describe('the host’s own picker', () => {
  test('Add clips asks the host, Cancel stops it, picked clips are added', async ({
    page,
  }) => {
    const problems = watchProblems(page);
    await mount(
      page,
      [
        { kind: 'file', path: VIDEOS.a.path, id: 'lib-a' },
        { kind: 'file', path: VIDEOS.b.path, id: 'lib-b' },
      ],
      {},
      { pickWith: true },
    );
    await editorReady(page);
    const addClips = page.getByRole('button', {
      name: 'Add clips',
      exact: true,
    });
    const waiting = page.getByRole('status').filter({
      hasText: 'Choosing videos from your library…',
    });
    const picks = (): Promise<Harness['picks']> =>
      page.evaluate(() => window.harness.picks);

    // Cancel: the host's signal aborts and the editor is usable again.
    await addClips.click();
    await expect(waiting).toBeVisible();
    expect(await picks()).toEqual([
      {
        kind: 'video',
        maxCount: 18,
        selectedIds: ['lib-a', 'lib-b'],
        aborted: false,
      },
    ]);
    await waiting.getByRole('button', { name: 'Cancel' }).click();
    await expect(waiting).toBeHidden();
    expect((await picks())[0].aborted).toBe(true);

    // The host answers with a video from its own API (a URL with headers).
    await addClips.click();
    await expect(waiting).toBeVisible();
    await page.evaluate(() =>
      window.harness.answerPick?.([
        { kind: 'url', path: '/videos/clip-c.mov', id: 'lib-c' },
      ]),
    );
    await expect(waiting).toBeHidden();
    // Its tile is on the timeline at once (loading, then analysing), and
    // the editor stays usable; its highlights replace the tile.
    const tile = page.getByRole('group', { name: /^Adding clip-c/ });
    await expect(tile).toBeVisible();
    await expect(page.locator('[inert]')).toHaveCount(0);
    await expect(page.getByText(/^\d+ clips? added\.$/)).toBeVisible({
      timeout: 60_000,
    });
    await expect(tile).toBeHidden();

    // The next pick knows what the edit holds; Escape cancels it.
    await addClips.click();
    await expect(waiting).toBeVisible();
    expect((await picks())[2]).toMatchObject({
      maxCount: 17,
      selectedIds: ['lib-a', 'lib-b', 'lib-c'],
    });
    await page.keyboard.press('Escape');
    await expect(waiting).toBeHidden();
    expect((await picks())[2].aborted).toBe(true);
    expect(await errors(page)).toEqual([]);
    expect(problems).toEqual([]);
  });
});

test.describe('the host’s songs', () => {
  const SONG = '/songs/pop-city-40s.mp3';
  const musicLane = (page: Page) =>
    page.getByRole('button', { name: /^Music: .*Change music$/ }).first();

  test('Music → From your library: the host’s song becomes the music and is exported', async ({
    page,
  }) => {
    const problems = watchProblems(page);
    await mount(page, [files[0], files[1]], {}, { musicPick: true });
    await editorReady(page);
    await musicLane(page).click();
    const dialog = page.getByRole('dialog', { name: 'Music' });
    await dialog.getByRole('button', { name: 'From your library…' }).click();

    // The editor waits for the host's picker, its own dialog out of the way.
    const waiting = page.getByRole('status').filter({
      hasText: 'Choosing music from your library…',
    });
    await expect(waiting).toBeVisible();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => window.harness.picks)).toEqual([
      { kind: 'audio', maxCount: 1, selectedIds: [], aborted: false },
    ]);
    await page.evaluate(
      path =>
        window.harness.answerPick?.([
          {
            kind: 'url',
            path,
            cdn: true,
            id: 'song-1',
            title: 'City Song',
            artist: 'Komiku',
          },
        ]),
      SONG,
    );

    // Read and analysed in the browser, then chosen: cut on its beats.
    const choice = dialog.getByRole('radio', { name: /City Song/ });
    await expect(choice).toHaveAttribute('aria-checked', 'true', {
      timeout: 60_000,
    });
    await expect(dialog.getByText('Your music')).toBeVisible();
    await expect(dialog.getByText('Komiku · 100 BPM')).toBeVisible();
    await expect(
      dialog.getByRole('slider', { name: /Start at/ }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(musicLane(page)).toHaveAccessibleName(/^Music: City Song/);

    // Asked again, the picker is told which songs the editor already has.
    await musicLane(page).click();
    await dialog.getByRole('button', { name: 'From your library…' }).click();
    await expect(waiting).toBeVisible();
    expect((await page.evaluate(() => window.harness.picks))[1]).toMatchObject({
      kind: 'audio',
      selectedIds: ['song-1'],
    });
    await waiting.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();

    const facts = await exportVideo(page);
    await expectGoodExport(facts);
    expect(await errors(page)).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('config.music: songs are offered under Your music; a missing one is reported with its id', async ({
    page,
  }) => {
    await mount(
      page,
      [files[0], files[1]],
      {},
      {
        music: [
          { kind: 'loader', path: SONG, id: 'loaded', title: 'Loaded song' },
          {
            kind: 'url',
            path: `${SONG}?status=404`,
            id: 'missing',
            title: 'Gone',
          },
        ],
      },
    );
    await editorReady(page);
    await expect
      .poll(async () => (await errors(page)).map(e => [e.code, e.inputId]), {
        timeout: 60_000,
      })
      .toEqual([['E_URI_ACCESS', 'missing']]);
    await musicLane(page).click();
    const dialog = page.getByRole('dialog', { name: 'Music' });
    await expect(
      dialog.getByRole('radio', { name: /Loaded song/ }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(dialog.getByRole('radio', { name: /Gone/ })).toHaveCount(0);
    // No picker from the host: no From your library button.
    await expect(
      dialog.getByRole('button', { name: 'From your library…' }),
    ).toHaveCount(0);
  });
});
