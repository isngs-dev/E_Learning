import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import pg from 'pg';

export const test = base.extend<{ consoleErrors: string[]; ipRateLimits: undefined }>({
  /**
   * Every E2E request comes from 127.0.0.1, so per-IP rate limits would be shared by the
   * whole suite. Clearing the per-IP buckets before each test scopes them to that test.
   * The limits themselves are covered by the integration tests; per-email limits stay.
   */
  ipRateLimits: [
    // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured argument.
    async ({}, use) => {
      const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
      await db.connect();
      try {
        await db.query(`delete from rate_limits where key like '%:ip:%'`);
      } finally {
        await db.end();
      }
      await use(undefined);
    },
    { auto: true },
  ],
  /** Fails the test on any console error, which includes Content Security Policy violations. */
  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await use(errors);
    expect(errors, 'browser console errors').toEqual([]);
  },
});

export { expect };

export async function expectNoAccessibilityViolations(page: Page): Promise<void> {
  // Entrance animations fade content in; measure contrast once they have finished.
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null))),
  );
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    // React Aria's off-screen announcer keeps each announcement for 7 seconds; entries can
    // point at an error message that has already been removed. It holds no page content.
    .exclude('[data-live-announcer]')
    .analyze();
  const describe = (v: (typeof results.violations)[number]) =>
    `${v.id}: ${v.help} [${v.nodes.map((node) => node.target.join(' ')).join(', ')}]`;
  expect(results.violations.map(describe)).toEqual([]);
}

export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}
