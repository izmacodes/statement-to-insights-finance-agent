import { mkdirSync } from 'node:fs';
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

test.describe('MINIZ Hospital Operations E2E', () => {
  test('blocks unauthenticated deep links, authenticates coordinator, monitors cases, resolves conflict, and logs out', async ({
    page,
  }) => {
    const runtimeErrors: string[] = [];
    page.on('pageerror', (err) => runtimeErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        runtimeErrors.push(`console.error: ${msg.text()}`);
      }
    });

    // Direct URL access without authentication must be blocked
    await page.goto('/cases/MNZ-2026-101');
    await expect(page.getByTestId('login-screen')).toBeVisible();
    await expect(page.getByTestId('route-blocked-notice')).toBeVisible();

    // Invalid credentials show clear error
    await page.getByTestId('login-username').fill('coord.arya');
    await page.getByTestId('login-password').fill('bad-pass');
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-error')).toBeVisible();
    // Clear expected 401 console error from the intentional invalid-login test above
    runtimeErrors.length = 0;

    // Fill demo Coordinator account and sign in
    await page.getByTestId('fill-demo-coordinator').click();
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('phase3-dashboard')).toBeVisible();
    await expect(page.getByTestId('logged-in-user')).toContainText('Transplant Coordinator');

    // Seeded cases visible with distinct connection states
    await expect(page.getByTestId('case-card-MNZ-2026-101')).toBeVisible();
    await expect(page.getByTestId('case-card-MNZ-2026-102')).toBeVisible();
    await expect(page.getByTestId('case-card-MNZ-2026-103')).toContainText('CONNECTION UNAVAILABLE');

    // Create a new transplant case
    const uniqueSuffix = String(Date.now()).slice(-4);
    const newCaseId = `MNZ-E2E-${uniqueSuffix}`;
    const newOrganId = `ORG-E2E-${uniqueSuffix}`;
    await page.getByTestId('toggle-create-case-btn').click();
    await page.getByTestId('new-case-id').fill(newCaseId);
    await page.getByTestId('new-organ-id').fill(newOrganId);
    await page.getByTestId('submit-create-case').click();
    await expect(page.getByTestId(`case-card-${newCaseId}`)).toBeVisible();

    // Open individual case monitor & ingest synthetic event
    await page.getByTestId(`open-case-${newCaseId}`).click();
    await expect(page.getByTestId(`case-monitor-${newCaseId}`)).toBeVisible();
    await expect(page.getByTestId('case-live-countdown')).toBeVisible();
    await page.getByTestId('submit-synthetic-event').click();
    await expect(page.getByTestId('case-action-success')).toBeVisible();
    await expect(page.getByTestId('case-step-compatibility_testing')).toContainText('Completed');

    // Navigate through Alert Centre, Confirmations, Timeline, Connections, Audit, Scenario Replay
    await page.getByTestId('nav-alerts').click();
    await expect(page.getByTestId('phase3-alerts-view')).toBeVisible();

    await page.getByTestId('nav-confirmations').click();
    await expect(page.getByTestId('phase3-confirmations-view')).toBeVisible();
    const firstReasonInput = page.locator('[data-testid^="conf-reason-"]').first();
    if (await firstReasonInput.isVisible()) {
      await firstReasonInput.fill('Verified theatre schedule slot with OT nurse on duty');
      await page.locator('[data-testid^="accept-a-"]').first().click();
      await expect(page.getByTestId('confirm-success-banner')).toBeVisible();
    }

    await page.getByTestId('nav-timeline').click();
    await expect(page.getByTestId('phase3-timeline-view')).toBeVisible();

    await page.getByTestId('nav-connections').click();
    await expect(page.getByTestId('phase3-connections-view')).toBeVisible();

    await page.getByTestId('nav-audit').click();
    await expect(page.getByTestId('phase3-audit-view')).toBeVisible();
    await expect(page.getByTestId('phase3-audit-view')).toContainText('USER_LOGIN');

    await page.getByTestId('nav-scenarios').click();
    await expect(page.getByTestId('scenario-sandbox-view')).toBeVisible();

    // Logout returns to login gate and protects routes
    await page.getByTestId('logout-btn').click();
    await expect(page.getByTestId('login-screen')).toBeVisible();
    await page.goto('/alerts');
    await expect(page.getByTestId('login-screen')).toBeVisible();
    await expect(page.getByTestId('route-blocked-notice')).toBeVisible();

    expect(runtimeErrors).toEqual([]);
  });

  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    test(`checks dashboard layout has no overlapping cards at ${vp.width}x${vp.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(vp);
      await page.goto('/');
      await page.getByTestId('fill-demo-coordinator').click();
      await page.getByTestId('login-submit').click();
      await expect(page.getByTestId('phase3-dashboard')).toBeVisible();
      await page.waitForTimeout(350);

      const screenshotsDir = resolve(import.meta.dirname, '..', 'screenshots');
      mkdirSync(screenshotsDir, { recursive: true });
      await page.screenshot({
        path: resolve(screenshotsDir, `phase3_dash_${vp.width}x${vp.height}.png`),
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
          metricCards: collectRects('.metric-card'),
          caseCards: collectRects('.case-card'),
        };
      });

      expect(layoutReport.overflowX).toBe(false);
      for (const group of [layoutReport.metricCards, layoutReport.caseCards]) {
        for (let i = 0; i < group.length; i += 1) {
          for (let j = i + 1; j < group.length; j += 1) {
            expect(rectsOverlap(group[i], group[j])).toBe(false);
          }
        }
      }
    });
  }

  test('disables infinite animations under prefers-reduced-motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.getByTestId('fill-demo-coordinator').click();
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('phase3-dashboard')).toBeVisible();

    const infiniteWebAnimations = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((anim) => anim.playState === 'running' && anim.effect?.getTiming().iterations === Infinity)
        .length
    );
    expect(infiniteWebAnimations).toBe(0);
  });

  test('renders mobile viewport without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByTestId('fill-demo-coordinator').click();
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('phase3-dashboard')).toBeVisible();
    const overflowX = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflowX).toBe(false);
  });
});
