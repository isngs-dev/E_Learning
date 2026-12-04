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
  signInViaApi,
  strongPassword,
  uniqueEmail,
  waitForPasswordLink,
} from './support.ts';

test.use({ storageState: ADMIN_STATE });

test.describe('user administration', () => {
  test('meets WCAG 2.2 AA automated checks and fits the viewport', async ({ page }) => {
    await page.goto('/admin/users');
    await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
  });

  test('invites a Learner who sets a password and gets only the Learner area', async ({
    page,
    browser,
  }, testInfo) => {
    // An email round trip, two password saves and a sign-in: argon2 hashing makes this
    // journey slower than 30 s when the whole suite runs in parallel.
    test.setTimeout(60_000);
    const email = uniqueEmail(testInfo, 'invitee');
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'Invite user' }).click();
    const dialog = page.getByRole('dialog', { name: 'Invite a user' });
    await dialog.getByLabel('Full name').fill('Jordan Invitee');
    await dialog.getByLabel('Email address').fill(email);
    await expectNoAccessibilityViolations(page);
    await dialog.getByRole('button', { name: 'Send invitation' }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole('status').filter({ hasText: `Invitation sent to ${email}.` }),
    ).toBeVisible();

    await page.getByLabel('Search').fill(email);
    const row = page.getByRole('row').filter({ hasText: email });
    await expect(row.getByText('Invited', { exact: true })).toBeVisible();
    await expect(row.getByText('User/Learner')).toBeVisible();

    // The Learner, in their own browser.
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const learner = await context.newPage();
    await learner.goto(await waitForPasswordLink(learner.request, email, /account/));
    await expect(
      learner.getByRole('heading', { level: 1, name: 'Set your password' }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(learner);
    await learner.getByLabel('Password', { exact: true }).fill('password1234');
    await learner.getByLabel('Confirm new password').fill('password1234');
    await learner.getByRole('button', { name: 'Save password' }).click();
    await expect(learner.getByText('This password is too common.', { exact: false })).toBeVisible();

    const password = strongPassword();
    await learner.getByLabel('Password', { exact: true }).fill(password);
    await learner.getByLabel('Confirm new password').fill(password);
    await learner.getByRole('button', { name: 'Save password' }).click();
    await expect(
      learner.getByRole('heading', { level: 1, name: 'Your password is set' }),
    ).toBeVisible();

    await learner.getByRole('link', { name: 'Sign in' }).click();
    await learner.getByLabel('Email address').fill(email);
    await learner.getByLabel('Password', { exact: true }).fill(password);
    await learner.getByRole('button', { name: 'Sign in' }).click();
    await expect(learner).toHaveURL(/\/learner\/courses$/);
    await expect(learner.getByRole('heading', { level: 1, name: 'My courses' })).toBeVisible();
    await expect(learner.getByText('No courses yet')).toBeVisible();
    const nav = learner.getByRole('navigation', { name: 'Main' });
    await expect(nav.getByRole('link')).toHaveText(['My courses', 'Account']);
    await nav.getByRole('link', { name: 'Account' }).click();
    await expect(learner.getByText(email, { exact: true })).toBeVisible();
    await expectNoAccessibilityViolations(learner);
    await expectNoHorizontalScroll(learner);

    // Admin screens and APIs are refused.
    await learner.goto('/admin/users');
    await expect(learner).toHaveURL(/\/learner\/courses$/);
    expect((await learner.request.get('/api/v1/admin/users')).status()).toBe(403);

    await learner.getByRole('button', { name: 'Sign out' }).click();
    await expect(learner).toHaveURL(/\/sign-in$/);
    await learner.goto('/learner/account');
    await expect(learner).toHaveURL(/\/sign-in\?next=/);
    await context.close();

    await page.reload();
    await expect(row.getByText('Active', { exact: true })).toBeVisible();
  });

  test('deactivating a user signs them out at once', async ({ page, browser }, testInfo) => {
    const learner = await createLearner(page.request, testInfo, 'Casey Deactivated');
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const learnerPage = await context.newPage();
    await signInViaApi(learnerPage, learner.email, learner.password);
    await learnerPage.goto('/learner/account');
    await expect(learnerPage.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();

    await page.goto(`/admin/users?search=${encodeURIComponent(learner.email)}`);
    await page.getByRole('button', { name: 'Actions for Casey Deactivated' }).click();
    await page.getByRole('menuitem', { name: 'Deactivate' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Deactivate Casey Deactivated?' });
    await expect(confirm).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await confirm.getByRole('button', { name: 'Deactivate' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'has been deactivated' }),
    ).toBeVisible();
    const row = page.getByRole('row').filter({ hasText: learner.email });
    await expect(row.getByText('Deactivated', { exact: true })).toBeVisible();

    await learnerPage.reload();
    await expect(learnerPage).toHaveURL(/\/sign-in/);
    await learnerPage.getByLabel('Email address').fill(learner.email);
    await learnerPage.getByLabel('Password', { exact: true }).fill(learner.password);
    await learnerPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(learnerPage.getByRole('alert')).toContainText('Your account is not active');
    await context.close();
  });

  test('rejects an email address that is already registered', async ({ page }) => {
    const { email } = JSON.parse(readFileSync(ADMIN_CREDENTIALS, 'utf8')) as { email: string };
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'Invite user' }).click();
    const dialog = page.getByRole('dialog', { name: 'Invite a user' });
    await dialog.getByLabel('Full name').fill('Someone Else');
    await dialog.getByLabel('Email address').fill(email.toUpperCase());
    await dialog.getByRole('button', { name: 'Send invitation' }).click();
    await expect(dialog.getByText('A user with this email address already exists.')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('Admin account page meets WCAG 2.2 AA automated checks', async ({ page }) => {
    await page.goto('/admin/account');
    await expect(page.getByRole('heading', { level: 2, name: 'Change password' })).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
  });
});
