import { randomUUID } from 'node:crypto';
import pg from 'pg';
import {
  expect,
  expectNoAccessibilityViolations,
  expectNoHorizontalScroll,
  test,
} from './fixtures.ts';
import { ADMIN_STATE, createLearner, ORIGIN_HEADER, signInViaApi } from './support.ts';

test.use({ storageState: ADMIN_STATE });

/** A published course row; building and publishing one through the UI is covered by courses.spec. */
async function publishedCourse(title: string) {
  const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query<{ id: string }>(
      `insert into courses (code, title, status, published_at, created_by)
       select $1, $2, 'PUBLISHED', now(), id from users where email = 'first-admin@example.test'
       returning id`,
      [`E2E-${randomUUID().slice(0, 8)}`, title],
    );
    const id = rows[0]?.id;
    if (id === undefined) throw new Error('course insert failed');
    return id;
  } finally {
    await db.end();
  }
}

test.describe('enrolment', () => {
  test('an Admin groups learners in a batch, enrols them, and withdraws one', async ({
    page,
    browser,
  }, testInfo) => {
    // Two learners are invited by email and set their passwords.
    test.setTimeout(90_000);
    const tag = randomUUID().slice(0, 6);
    const courseTitle = `Forklift Safety ${tag}`;
    const courseId = await publishedCourse(courseTitle);
    const pat = await createLearner(page.request, testInfo, `Pat ${tag}`);
    const robin = await createLearner(page.request, testInfo, `Robin ${tag}`);

    await page.goto('/admin/batches');
    await expect(page.getByRole('heading', { level: 1, name: 'Batches' })).toBeVisible();
    await page.getByRole('button', { name: 'New batch' }).click();
    const batchDialog = page.getByRole('dialog', { name: 'New batch' });
    await batchDialog.getByLabel('Name').fill(`Intake ${tag}`);
    await batchDialog.getByRole('button', { name: 'Create batch' }).click();
    await expect(page.getByText(`Intake ${tag} created.`)).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);

    // Enrol both from the course's enrolment list.
    await page.goto(`/admin/enrolments?courseId=${courseId}`);
    await expect(page.getByText('No enrolments match these filters')).toBeVisible();
    await page.getByRole('button', { name: 'Enrol learners' }).click();
    const dialog = page.getByRole('dialog', { name: 'Enrol learners' });
    await dialog.getByRole('button', { name: /Batch/ }).click();
    await page.getByRole('option', { name: `Intake ${tag}` }).click();
    await dialog.getByLabel('Find learners').fill(tag);
    await dialog.getByText(`Pat ${tag}`).click();
    await dialog.getByText(`Robin ${tag}`).click();
    await expect(dialog.getByText('2 learners selected')).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await dialog.getByRole('button', { name: 'Enrol 2' }).click();
    await expect(page.getByText('2 learners enrolled.')).toBeVisible();
    const rows = page.getByRole('region', { name: 'Enrolments' }).getByRole('row');
    await expect(rows.filter({ hasText: `Intake ${tag}` })).toHaveCount(2);

    // Enrolling someone twice is reported, not duplicated.
    await page.getByRole('button', { name: 'Enrol learners' }).click();
    await dialog.getByLabel('Find learners').fill(`Pat ${tag}`);
    await dialog.getByText(`Pat ${tag}`).click();
    await dialog.getByRole('button', { name: 'Enrol 1' }).click();
    await expect(page.getByText('1 learner was already enrolled.')).toBeVisible();
    await expect(rows.filter({ hasText: tag })).toHaveCount(2);

    // Withdraw Robin; the record stays, marked Withdrawn.
    await page.getByRole('button', { name: `Actions for Robin ${tag} in ${courseTitle}` }).click();
    await page.getByRole('menuitem', { name: 'Withdraw' }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Their records are kept');
    await confirm.getByRole('button', { name: 'Withdraw' }).click();
    await expect(
      page.getByText(`Robin ${tag} has been withdrawn from ${courseTitle}.`),
    ).toBeVisible();
    await expect(rows.filter({ hasText: `Robin ${tag}` })).toContainText('Withdrawn');
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);

    // Each learner sees only what is currently assigned to them.
    for (const [account, sees] of [
      [pat, true],
      [robin, false],
    ] as const) {
      const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
      const learner = await context.newPage();
      await signInViaApi(learner, account.email, account.password);
      await learner.goto('/learner/courses');
      if (sees) {
        await expect(learner.getByRole('link', { name: courseTitle })).toBeVisible();
        await expect(learner.getByText(/Assigned/)).toBeVisible();
      } else {
        await expect(learner.getByText('No courses yet')).toBeVisible();
        await learner.goto(`/learner/courses/${courseId}`);
        await expect(learner.getByRole('heading', { name: courseTitle })).toHaveCount(0);
      }
      await context.close();
    }
  });

  test('renames a learner and assigns a course from their page by keyboard', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'keyboard journeys run on desktop and tablet');
    const tag = randomUUID().slice(0, 6);
    const courseTitle = `Ladder Use ${tag}`;
    await publishedCourse(courseTitle);
    const invited = await page.request.post('/api/v1/admin/users', {
      headers: ORIGIN_HEADER,
      data: { name: `Lee ${tag}`, email: `lee-${tag}@example.test`, role: 'LEARNER' },
    });
    const { id } = (await invited.json()) as { id: string };

    await page.goto('/admin/users');
    await page.getByRole('link', { name: `Lee ${tag}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Lee ${tag}` })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/admin/users/${id}$`));
    await expect(page.getByText(`No courses assigned to Lee ${tag} yet.`)).toBeVisible();
    await expectNoAccessibilityViolations(page);

    await page.getByRole('button', { name: 'Edit name' }).click();
    const rename = page.getByRole('dialog', { name: 'Edit name' });
    await rename.getByLabel('Name').fill(`Leigh ${tag}`);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: `Leigh ${tag}` })).toBeVisible();
    await expect(page.getByText(`Name changed to Leigh ${tag}.`)).toBeVisible();

    await page.getByRole('button', { name: 'Assign course' }).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: `Assign a course to Leigh ${tag}` });
    await expect(dialog).toBeVisible();
    const courseField = dialog.getByRole('button', { name: /Course/ });
    await expect(courseField).toHaveAccessibleName(/^Select…/);
    await courseField.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.type(courseTitle);
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: 'Assign course' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('1 learner enrolled.')).toBeVisible();
    await expect(
      page.getByRole('region', { name: `Courses assigned to Leigh ${tag}` }),
    ).toContainText(courseTitle);
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
  });
});
