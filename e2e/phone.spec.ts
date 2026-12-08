import { devices, expect, test } from '@playwright/test';
import { VIDEOS, editorReady, mount } from './helpers';

// A phone: touch, 412 × 915 (Pixel 7), Chromium.
const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } =
  devices['Pixel 7'];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

const files = [VIDEOS.a, VIDEOS.b, VIDEOS.c].map(v => ({
  kind: 'file' as const,
  path: v.path,
}));

/** Saves a picture of the page when E2E_SHOTS names a folder. */
async function shot(
  page: import('@playwright/test').Page,
  name: string,
): Promise<void> {
  const dir = process.env.E2E_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

test.describe('on a phone', () => {
  test('edits with the timeline, the tool bars and the dock', async ({
    page,
  }) => {
    await mount(page, files);
    await editorReady(page);
    await shot(page, '1-project');

    const tools = page.getByRole('toolbar', { name: 'Edit tools' });
    await expect(tools).toBeVisible();
    await expect(page.getByRole('region', { name: 'Timeline' })).toBeVisible();

    // A tap picks a clip: the clip bar replaces the edit tools.
    const clip = page.getByRole('option').first();
    await clip.tap();
    const clipTools = page.getByRole('toolbar', { name: 'Clip tools' });
    await expect(clipTools).toBeVisible();
    await expect(tools).toBeHidden();
    await shot(page, '2-clip');

    // Trim opens in the dock with its strip; Cancel comes back.
    await clipTools.getByRole('button', { name: 'Trim' }).tap();
    await expect(clipTools).toBeHidden();
    await shot(page, '3-trim');
    await page.getByRole('button', { name: 'Cancel' }).tap();
    await expect(clipTools).toBeVisible();

    // Done lets go of the clip.
    await page.getByRole('button', { name: 'Done', exact: true }).tap();
    await expect(tools).toBeVisible();

    // The settings chip opens Video settings in the dock; its close shuts it.
    await page.getByRole('button', { name: /^Video settings/ }).tap();
    await expect(tools).toBeHidden();
    await shot(page, '4-settings');
    await page.getByRole('button', { name: 'Close video settings' }).tap();
    await expect(tools).toBeVisible();

    // Filters for the whole edit.
    await tools.getByRole('button', { name: 'Filters' }).tap();
    await shot(page, '5-filters');
  });

  test('Best parts is one page with Update edit pinned; Export is a sheet', async ({
    page,
  }) => {
    await mount(page, files);
    await editorReady(page);
    await page.getByRole('option').first().tap();
    await page.getByRole('button', { name: 'Best part' }).tap();
    const update = page.getByRole('button', { name: 'Update edit' });
    await expect(update).toBeInViewport();
    await expect(page.getByRole('radio', { name: /Keep/ })).toBeVisible();
    await shot(page, '6-best-parts');
    await update.tap();

    await expect(
      page.getByRole('toolbar', { name: 'Edit tools' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Export', exact: true }).tap();
    const sheet = page.getByRole('dialog', { name: 'Export' });
    await expect(sheet).toBeVisible();
    // The file name waits for a tap: no keyboard over the sheet at once.
    await expect(sheet.getByRole('textbox')).not.toBeFocused();
    await shot(page, '7-export');
  });
});
