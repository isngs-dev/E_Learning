import { readFileSync } from 'node:fs';
import {
  expect,
  expectNoAccessibilityViolations,
  expectNoHorizontalScroll,
  test,
} from './fixtures.ts';
import {
  ADMIN_CREDENTIALS,
  ADMIN_STATE,
  createLearner,
  strongPassword,
  waitForPasswordLink,
} from './support.ts';

const admin = () =>
  JSON.parse(readFileSync(ADMIN_CREDENTIALS, 'utf8')) as { email: string; password: string };

test.describe('sign in', () => {
  test('meets WCAG 2.2 AA automated checks and fits the viewport', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveTitle(/^Sign in · /);
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
  });

  test('sends signed-out visitors to sign in, and back to where they were going', async ({
    page,
  }) => {
    await page.goto('/admin/system-status');
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fadmin%2Fsystem-status$/);
    const { email, password } = admin();
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'System status' })).toBeVisible();
  });

  test('shows one generic error for unknown accounts and wrong passwords', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill('nobody@example.test');
    await page.getByLabel('Password', { exact: true }).fill('Not-The-Password-1');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('The email or password is incorrect.');
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test('validates required fields before sending', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter email address.')).toBeVisible();
    await expect(page.getByLabel('Email address')).toBeFocused();
  });

  test('works with the keyboard alone', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard journey is covered on desktop and tablet');
    const { email, password } = admin();
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('Email address')).toBeFocused();
    await page.keyboard.type(email);
    await page.keyboard.press('Tab');
    await page.keyboard.type(password);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
});

test.describe('password recovery', () => {
  test.use({ storageState: ADMIN_STATE });

  test('resets a forgotten password from the emailed link', async ({ page, browser }, testInfo) => {
    const learner = await createLearner(page.request, testInfo);
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const visitor = await context.newPage();

    await visitor.goto('/sign-in');
    await visitor.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(
      visitor.getByRole('heading', { level: 1, name: 'Reset your password' }),
    ).toBeVisible();
    await visitor.getByLabel('Email address').fill(learner.email);
    await visitor.getByRole('button', { name: 'Send reset link' }).click();
    await expect(visitor.getByRole('status').filter({ hasText: 'Check your email' })).toBeVisible();

    const link = await waitForPasswordLink(visitor.request, learner.email, /Reset/);
    await visitor.goto(link);
    await expect(
      visitor.getByRole('heading', { level: 1, name: 'Choose a new password' }),
    ).toBeVisible();
    // The token is removed from the address bar once read.
    await expect(visitor).toHaveURL(/\/set-password$/);
    const newPassword = strongPassword();
    await visitor.getByLabel('New password', { exact: true }).fill(newPassword);
    await visitor.getByLabel('Confirm new password').fill(newPassword);
    await visitor.getByRole('button', { name: 'Save password' }).click();
    await expect(
      visitor.getByRole('heading', { level: 1, name: 'Your password has been changed' }),
    ).toBeVisible();

    await visitor.getByRole('link', { name: 'Sign in' }).click();
    await visitor.getByLabel('Email address').fill(learner.email);
    await visitor.getByLabel('Password', { exact: true }).fill(newPassword);
    await visitor.getByRole('button', { name: 'Sign in' }).click();
    await expect(visitor).toHaveURL(/\/learner\/courses$/);
    await context.close();
  });

  test('explains an invalid link and offers a new one', async ({ page }) => {
    await page.goto('/set-password#token=this-is-not-a-real-token-value');
    await expect(
      page.getByRole('heading', { level: 1, name: 'This link cannot be used' }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/set-password$/);
    await expect(page.getByRole('link', { name: 'Request a new link' })).toBeVisible();
    await expectNoAccessibilityViolations(page);
  });
});
