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
  ORIGIN_HEADER,
  setPasswordFromLink,
  strongPassword,
  totp,
  uniqueEmail,
  waitForCode,
  waitForPasswordLink,
} from './support.ts';

const admin = () =>
  JSON.parse(readFileSync(ADMIN_CREDENTIALS, 'utf8')) as {
    email: string;
    password: string;
    totpKey: string;
  };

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
    const { email, password, totpKey } = admin();
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    // D-35: Admins enter a code from their authenticator app after the password.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Enter your sign-in code' }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await page.getByLabel('Code').fill(totp(totpKey) === '000000' ? '111111' : '000000');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('alert')).toHaveText('The code is incorrect or has expired.');
    await page.getByLabel('Code').fill(totp(totpKey));
    await page.getByRole('button', { name: 'Continue' }).click();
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
    const { email, password, totpKey } = admin();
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
    await expect(page.getByLabel('Code')).toBeFocused();
    await page.keyboard.type(totp(totpKey));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  });
});

test.describe('Admin two-step sign-in set-up (S9.1)', () => {
  test.use({ storageState: ADMIN_STATE });

  test('a new Admin lands on the Admin screens and can set up two-step sign-in from Account', async ({
    page,
    browser,
  }, testInfo) => {
    const email = uniqueEmail(testInfo, 'admin');
    const password = strongPassword();
    const invite = await page.request.post('/api/v1/admin/users', {
      headers: ORIGIN_HEADER,
      data: { name: 'Morgan Admin', email, role: 'ADMIN' },
    });
    expect(invite.status()).toBe(201);
    await setPasswordFromLink(
      page.request,
      await waitForPasswordLink(page.request, email, /account/),
      password,
    );

    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const newAdmin = await context.newPage();
    await newAdmin.goto('/admin/users');
    await newAdmin.getByLabel('Email address').fill(email);
    await newAdmin.getByLabel('Password', { exact: true }).fill(password);
    await newAdmin.getByRole('button', { name: 'Sign in' }).click();

    // No set-up screen after sign-in (D-35, 2026-12-08): the page asked for opens.
    const heading = newAdmin.getByRole('heading', { level: 1, name: 'Set up two-step sign-in' });
    await expect(newAdmin.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
    await expect(heading).toHaveCount(0);

    await newAdmin.goto('/admin/account');
    await expect(newAdmin.getByText('Off. Add a code')).toBeVisible();
    await newAdmin.getByRole('button', { name: 'Set up two-step sign-in' }).click();
    await expect(heading).toBeVisible();
    // Cancel goes back to Account; set-up starts again from there.
    await newAdmin.getByRole('button', { name: 'Cancel' }).click();
    await expect(newAdmin.getByText('Off. Add a code')).toBeVisible();
    await newAdmin.getByRole('button', { name: 'Set up two-step sign-in' }).click();
    await newAdmin.getByLabel('Password', { exact: true }).fill(password);
    await newAdmin.getByRole('button', { name: 'Continue' }).click();

    await expect(
      newAdmin.getByRole('img', { name: 'QR code for your authenticator app' }),
    ).toBeVisible();
    const key = (await newAdmin.getByLabel('Set-up key').textContent()) ?? '';
    await expect(
      newAdmin.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem'),
    ).toHaveCount(10);
    await expectNoAccessibilityViolations(newAdmin);
    await newAdmin.getByLabel('6-digit code').fill(totp(key));
    await newAdmin.getByRole('button', { name: 'Turn on two-step sign-in' }).click();
    await expect(newAdmin.getByText('On. Sign-in asks for a code')).toBeVisible();
    await context.close();
  });
});

test.describe('password recovery', () => {
  test.use({ storageState: ADMIN_STATE });

  test('resets a forgotten password with an emailed code on the same page (D-47)', async ({
    page,
    browser,
  }, testInfo) => {
    const learner = await createLearner(page.request, testInfo);
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const visitor = await context.newPage();

    await visitor.goto('/sign-in');
    await visitor.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(
      visitor.getByRole('heading', { level: 1, name: 'Reset your password' }),
    ).toBeVisible();
    await visitor.getByLabel('Email address').fill(learner.email);
    await visitor.getByRole('button', { name: 'Send code' }).click();
    await expect(
      visitor.getByRole('heading', { level: 1, name: 'Choose a new password' }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(visitor);

    const newPassword = strongPassword();
    await visitor.getByLabel('6-digit code').fill('000000');
    await visitor.getByLabel('New password', { exact: true }).fill(newPassword);
    await visitor.getByLabel('Confirm new password').fill(newPassword);
    await visitor.getByRole('button', { name: 'Set new password' }).click();
    await expect(visitor.getByText('The code is incorrect or has expired.')).toBeVisible();

    const code = await waitForCode(visitor.request, learner.email, /reset code/);
    await visitor.getByLabel('6-digit code').fill(code);
    await visitor.getByRole('button', { name: 'Set new password' }).click();
    await expect(
      visitor.getByRole('heading', { level: 1, name: 'Password changed' }),
    ).toBeVisible();

    await visitor.getByRole('link', { name: 'Sign in' }).click();
    await visitor.getByLabel('Email address').fill(learner.email);
    await visitor.getByLabel('Password', { exact: true }).fill(newPassword);
    await visitor.getByRole('button', { name: 'Sign in' }).click();
    await expect(visitor).toHaveURL(/\/learner\/courses$/);
    await context.close();
  });

  test('a learner signs up with an emailed code and lands on their courses', async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const visitor = await context.newPage();
    const email = uniqueEmail(testInfo, 'signup');
    const password = strongPassword();

    await visitor.goto('/sign-in');
    await visitor.getByRole('link', { name: 'Create an account' }).click();
    await expect(
      visitor.getByRole('heading', { level: 1, name: 'Create a learner account' }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(visitor);
    await expectNoHorizontalScroll(visitor);
    await visitor.getByLabel('Full name').fill('Sam Signup');
    await visitor.getByLabel('Email address').fill(email);
    await visitor.getByLabel('Password', { exact: true }).fill(password);
    await visitor.getByLabel('Confirm new password').fill(password);
    await visitor.getByRole('button', { name: 'Continue' }).click();
    await expect(
      visitor.getByRole('heading', { level: 1, name: 'Check your email' }),
    ).toBeVisible();

    await visitor
      .getByLabel('6-digit code')
      .fill(await waitForCode(visitor.request, email, /sign-up code/));
    await visitor.getByRole('button', { name: 'Create account' }).click();
    await expect(visitor).toHaveURL(/\/learner\/courses$/);
    await expect(visitor.getByRole('link', { name: 'Browse courses' }).first()).toBeVisible();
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
