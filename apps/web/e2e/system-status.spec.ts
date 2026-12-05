import {
  expect,
  expectNoAccessibilityViolations,
  expectNoHorizontalScroll,
  test,
} from './fixtures.ts';
import { ADMIN_STATE } from './support.ts';

test.use({ storageState: ADMIN_STATE });

test.describe('system status page', () => {
  test('shows live service readiness', async ({ page, consoleErrors }) => {
    await page.goto('/admin/system-status');
    await expect(page.getByRole('heading', { level: 1, name: 'System status' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('All services are available.');

    const services = page.getByRole('region', { name: 'Services' });
    await expect(services.getByText('Application server')).toBeVisible();
    await expect(services.getByText('Available', { exact: true })).toHaveCount(2);
    await expect(services.getByText(/Last checked at/)).toBeVisible();
    expect(consoleErrors).toEqual([]);
  });

  test('re-checks readiness on demand', async ({ page }) => {
    await page.goto('/admin/system-status');
    await expect(page.getByRole('status')).toHaveText('All services are available.');
    const readiness = page.waitForResponse(
      (res) => res.url().endsWith('/health/ready') && res.status() === 200,
    );
    await page.getByRole('button', { name: 'Check again' }).click();
    await readiness;
    await expect(page.getByRole('status')).toHaveText('All services are available.');
  });

  test('reports an unreachable server without technical detail', async ({ page }) => {
    await page.route('**/health/ready', (route) => route.abort('connectionrefused'));
    await page.goto('/admin/system-status');
    await expect(page.getByRole('status')).toHaveText(
      'The application server could not be reached.',
    );
    await expect(page.getByText('Unavailable', { exact: true })).toBeVisible();
    await expect(page.getByText('Unknown', { exact: true })).toBeVisible();
  });

  test('reports an unavailable database', async ({ page }) => {
    await page.route('**/health/ready', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ status: 'unavailable', checks: { database: 'unavailable' } }),
      }),
    );
    await page.goto('/admin/system-status');
    await expect(page.getByRole('status')).toHaveText('Some services are unavailable.');
  });

  test('is operable by keyboard', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard journey is covered on desktop and tablet');
    await page.goto('/admin/system-status');
    await expect(page.getByRole('status')).toHaveText('All services are available.');
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('main')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Check again' })).toBeFocused();
  });

  test('meets WCAG 2.2 AA automated checks and fits the viewport', async ({ page }) => {
    await page.goto('/admin/system-status');
    await expect(page.getByRole('status')).toHaveText('All services are available.');
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
  });
});

test.describe('unknown routes', () => {
  test('show an accessible not-found page with a way back', async ({ page }) => {
    await page.goto('/this/page/does/not/exist');
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await page.getByRole('link', { name: 'Go to the start page' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
});

test.describe('production hardening', () => {
  test('serves strict security headers and hides API docs', async ({ request }) => {
    const page = await request.get('/');
    const csp = page.headers()['content-security-policy'];
    expect(csp).toContain("script-src 'self'");
    expect(page.headers()['x-content-type-options']).toBe('nosniff');

    const docs = await request.get('/api/docs/openapi.json');
    expect(docs.status()).toBe(404);
    expect(docs.headers()['content-type']).toContain('application/problem+json');
  });
});
