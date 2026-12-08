import { mkdirSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

interface RectBox {
  label: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function rectsOverlap(a: RectBox, b: RectBox): boolean {
  const horiz = a.left < b.right - 1 && a.right > b.left + 1;
  const vert = a.top < b.bottom - 1 && a.bottom > b.top + 1;
  return horiz && vert;
}

test.describe('Organ Timing UI against real uvicorn backend', () => {
  test('loads S3_transport_delay breach alert, switches scenarios, plays/pauses, and handles stream errors', async ({
    page,
  }) => {
    const writeRequests: string[] = [];
    page.on('request', (req) => {
      if (req.method() !== 'GET' && req.method() !== 'HEAD' && req.method() !== 'OPTIONS') {
        writeRequests.push(`${req.method()} ${req.url()}`);
      }
    });

    await page.goto('/');
    await expect(page.getByTestId('global-footer')).toContainText(
      'Synthetic data, decision support only'
    );

    // Select S3_transport_delay and verify PROJECTED_BREACH alert is visible
    const select = page.getByTestId('scenario-select');
    await select.selectOption('S3_transport_delay');
    await expect(page.getByTestId('alert-PROJECTED_BREACH')).toBeVisible();
    await expect(page.getByTestId('projected-vs-hard')).toContainText('vs 4.0h');

    // Switch to S4_theatre_clash, inspect conflict queue, and confirm locally (demo only)
    await select.selectOption('S4_theatre_clash');
    await expect(page.getByTestId('alert-R3_CONFLICT')).toBeVisible();
    await page.getByTestId('tab-confirmations').click();
    const confirmBtn = page.getByTestId('confirm-btn-theatre_booking');
    await expect(confirmBtn).toContainText('Demo only: not sent to backend');
    await confirmBtn.click();
    await expect(page.getByText('Confirmed locally (Demo only: not sent to backend)')).toBeVisible();

    // Switch to S1_on_time (15 events), Play, Pause mid-stream, and check Timeline
    await page.getByTestId('tab-overview').click();
    await select.selectOption('S1_on_time');
    await expect(page.getByTestId('step-node-compatibility_testing')).toBeVisible();

    await page.getByTestId('play-btn').click();
    await expect(page.getByTestId('playback-state')).toHaveText('playing');
    await page.getByTestId('pause-btn').click();
    await expect(page.getByTestId('playback-state')).toHaveText('paused');

    await page.getByTestId('tab-timeline').click();
    await expect(page.getByTestId('timeline-view')).toContainText('Synthetic data, decision support only');

    // Trigger a stream error and verify Retry button appears and recovers
    await page.getByTestId('tab-overview').click();
    await page.getByTestId('reset-btn').click();
    await page.route('**/stream/**', (route) => route.abort('failed'));
    await page.getByTestId('play-btn').click();

    await expect(page.getByTestId('stream-error-banner')).toBeVisible();
    await expect(page.getByTestId('retry-btn')).toBeVisible();

    await page.unroute('**/stream/**');
    await page.getByTestId('retry-btn').click();
    await expect(page.getByTestId('stream-error-banner')).toBeHidden();

    expect(writeRequests).toEqual([]);
  });

  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    test(`checks layout has no overlapping elements at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await page.goto('/?scenario=S3_transport_delay');
      await expect(page.getByTestId('alert-PROJECTED_BREACH')).toBeVisible();
      await page.waitForTimeout(450);

      const screenshotsDir = resolve(import.meta.dirname, '..', 'screenshots');
      mkdirSync(screenshotsDir, { recursive: true });
      await page.screenshot({
        path: resolve(screenshotsDir, `s3_${vp.width}x${vp.height}.png`),
        fullPage: true,
      });

      const layoutReport = await page.evaluate(() => {
        const overflowX = document.documentElement.scrollWidth > window.innerWidth;

        const collectRects = (selector: string): RectBox[] =>
          Array.from(document.querySelectorAll(selector)).map((el, idx) => {
            const r = el.getBoundingClientRect();
            return {
              label: el.getAttribute('data-testid') || `${selector}#${idx}`,
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
            };
          });

        return {
          overflowX,
          stepNodes: collectRects('[data-testid^="step-node-"]'),
          metricCards: collectRects('.metric-card'),
          mainPanels: collectRects('.overview-grid > .screen-panel'),
          alertCards: collectRects('.alert-card'),
        };
      });

      expect(layoutReport.overflowX).toBe(false);

      for (const group of [
        layoutReport.stepNodes,
        layoutReport.metricCards,
        layoutReport.mainPanels,
        layoutReport.alertCards,
      ]) {
        for (let i = 0; i < group.length; i += 1) {
          for (let j = i + 1; j < group.length; j += 1) {
            expect(
              rectsOverlap(group[i], group[j]),
              `Overlap between ${group[i].label} and ${group[j].label} at ${vp.width}x${vp.height}`
            ).toBe(false);
          }
        }
      }
    });
  }

  test('disables infinite animations under prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?scenario=S4_theatre_clash');
    await expect(page.getByTestId('alert-R3_CONFLICT')).toBeVisible();

    const infiniteNodes = await page.locator('[data-infinite-motion="true"]').count();
    expect(infiniteNodes).toBe(0);

    await page.getByTestId('tab-confirmations').click();
    const infiniteConflicts = await page.locator('[data-infinite-motion="true"]').count();
    expect(infiniteConflicts).toBe(0);

    const infiniteWebAnimations = await page.evaluate(() => {
      return document
        .getAnimations()
        .filter((anim) => anim.playState === 'running' && anim.effect?.getTiming().iterations === Infinity)
        .length;
    });
    expect(infiniteWebAnimations).toBe(0);
  });

  test('records end-to-end demo video for S3_transport_delay', async ({ browser }) => {
    const demoDir = resolve(import.meta.dirname, '..', 'demo');
    mkdirSync(demoDir, { recursive: true });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      recordVideo: { dir: demoDir, size: { width: 1440, height: 900 } },
    });
    const page = await context.newPage();

    await page.goto('/?scenario=S3_transport_delay');
    await expect(page.getByTestId('alert-PROJECTED_BREACH')).toBeVisible();
    await page.waitForTimeout(500);

    await page.getByTestId('play-btn').click();
    await expect(page.getByTestId('playback-state')).toHaveText('completed', {
      timeout: 15000,
    });
    await page.waitForTimeout(400);

    await page.getByTestId('tab-timeline').click();
    await expect(page.getByTestId('timeline-view')).toContainText('S3-001');
    await page.waitForTimeout(400);

    const video = page.video();
    await context.close();

    if (!video) {
      throw new Error('Playwright video was not recorded');
    }
    const recordedPath = await video.path();
    renameSync(recordedPath, resolve(demoDir, 'demo_s3_transport_delay.webm'));
  });
});
