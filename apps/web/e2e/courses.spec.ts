import { randomUUID } from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import pg from 'pg';
import {
  expect,
  expectNoAccessibilityViolations,
  expectNoHorizontalScroll,
  test,
} from './fixtures.ts';
import { ADMIN_STATE, createLearner, ORIGIN_HEADER, signInViaApi } from './support.ts';

test.use({ storageState: ADMIN_STATE });

const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');
const mp4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from('ftypisom'),
  Buffer.alloc(64),
]);
const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]);

const code = () => `E2E-${randomUUID().slice(0, 8)}`;

/** Assigns a course to a learner directly; the Admin screens for this arrive in Sprint 3 (D-36). */
async function enrol(courseId: string, learnerEmail: string) {
  const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
  try {
    await db.query(
      `insert into enrolments (course_id, learner_id, enrolled_by)
       select $1, l.id, a.id from users l, users a
       where l.email = $2 and a.email = 'first-admin@example.test'`,
      [courseId, learnerEmail],
    );
  } finally {
    await db.end();
  }
}

async function createCourseViaApi(request: APIRequestContext, modules: string[]) {
  const res = await request.post('/api/v1/admin/courses', {
    headers: ORIGIN_HEADER,
    data: { code: code(), title: `Course ${randomUUID().slice(0, 4)}` },
  });
  const course = (await res.json()) as { id: string; title: string };
  for (const title of modules) {
    await request.post(`/api/v1/admin/courses/${course.id}/modules`, {
      headers: ORIGIN_HEADER,
      data: { title },
    });
  }
  return course;
}

async function addResource(
  page: Page,
  topicTitle: string,
  title: string,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  await page.getByRole('button', { name: `Add resource to ${topicTitle}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a resource' });
  await dialog.getByLabel('File').setInputFiles(file);
  await dialog.getByLabel('Title').fill(title);
  return dialog;
}

const resourceRow = (page: Page, title: string) =>
  page.locator('li[id^="resource-"]').filter({ hasText: title });

test.describe('courses', () => {
  test('an Admin builds and publishes a course and the assigned Learner opens it', async ({
    page,
    browser,
  }, testInfo) => {
    // Two uploads wait for the worker's checks, and the Learner is invited by email.
    test.setTimeout(90_000);
    const courseCode = code();
    await page.goto('/admin/courses');
    await expect(page.getByRole('heading', { level: 1, name: 'Courses' })).toBeVisible();
    await page.getByRole('button', { name: 'New course' }).click();
    const create = page.getByRole('dialog', { name: 'New course' });
    await create.getByLabel('Title').fill('Workplace Safety Basics');
    await create.getByLabel('Code').fill(courseCode);
    await create.getByLabel('Summary').fill('Core safety practices for every site.');
    await expectNoAccessibilityViolations(page);
    await create.getByRole('button', { name: 'Create course' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Workplace Safety Basics' }),
    ).toBeVisible();
    await expect(page.getByText('No modules yet')).toBeVisible();

    // Publishing an empty course explains what is missing.
    await page.getByRole('button', { name: 'Publish' }).click();
    const problems = page.getByRole('alert').filter({ hasText: 'can’t be published yet' });
    await expect(problems.getByText('Add at least one module.')).toBeVisible();

    await page.getByRole('button', { name: 'Add module' }).click();
    const moduleDialog = page.getByRole('dialog', { name: 'Add a module' });
    await moduleDialog.getByLabel('Title').fill('Hazards');
    await moduleDialog.getByRole('button', { name: 'Add module' }).click();
    await page.getByRole('button', { name: 'Add topic to Hazards' }).click();
    const topicDialog = page.getByRole('dialog', { name: 'Add a topic' });
    await topicDialog.getByLabel('Title').fill('Spotting hazards');
    await topicDialog.getByRole('button', { name: 'Add topic' }).click();

    const pdfDialog = await addResource(page, 'Spotting hazards', 'Hazard checklist', {
      name: 'Hazard checklist.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    });
    await expectNoAccessibilityViolations(page);
    await pdfDialog.getByRole('button', { name: 'Upload and add' }).click();
    await expect(pdfDialog).toBeHidden();
    await expect(
      resourceRow(page, 'Hazard checklist').getByText('Ready', { exact: true }),
    ).toBeVisible({
      timeout: 20_000,
    });

    const videoDialog = await addResource(page, 'Spotting hazards', 'Walkthrough video', {
      name: 'walkthrough.mp4',
      mimeType: 'video/mp4',
      buffer: mp4,
    });
    await videoDialog.getByText('Required to complete the course').click();
    await videoDialog.getByRole('button', { name: 'Upload and add' }).click();
    const videoRow = resourceRow(page, 'Walkthrough video');
    await expect(videoRow.getByText('Ready', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(videoRow).toContainText('Optional');

    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'The course is published' }),
    ).toBeVisible();
    await expect(page.getByText('Published', { exact: true })).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
    const courseId = new URL(page.url()).pathname.split('/').pop() ?? '';

    // The Learner, once assigned, sees the course and can open the PDF.
    const learnerAccount = await createLearner(page.request, testInfo, 'Sam Learner');
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const learner = await context.newPage();
    await signInViaApi(learner, learnerAccount.email, learnerAccount.password);
    await learner.goto('/learner/courses');
    await expect(learner.getByText('No courses yet')).toBeVisible();
    await enrol(courseId, learnerAccount.email);
    await learner.reload();
    await expectNoAccessibilityViolations(learner);
    await learner.getByRole('link', { name: 'Workplace Safety Basics' }).click();
    await expect(
      learner.getByRole('heading', { level: 1, name: 'Workplace Safety Basics' }),
    ).toBeVisible();
    // The player opens on the first required lesson file; the video is listed beside it.
    await expect(learner.getByRole('heading', { name: '1.1 Spotting hazards' })).toBeVisible();
    const video = learner
      .getByRole('complementary', { name: 'Course content' })
      .getByRole('link', { name: /Walkthrough video/ });
    await expect(video).toBeVisible();
    await expectNoAccessibilityViolations(learner);
    await expectNoHorizontalScroll(learner);

    const open = learner.getByRole('link', { name: /Open PDF/ });
    const href = (await open.getAttribute('href')) ?? '';
    const redirect = await learner.request.get(href, { maxRedirects: 0 });
    expect(redirect.status()).toBe(302);
    const file = await learner.request.get(redirect.headers().location ?? '');
    expect(file.status()).toBe(200);
    expect(file.headers()['content-type']).toBe('application/pdf');
    expect(Buffer.from(await file.body())).toEqual(pdf);

    await video.click();
    await expect(learner.getByLabel('Walkthrough video', { exact: true })).toBeVisible();
    await expectNoAccessibilityViolations(learner);

    // Admin screens and APIs stay closed to the Learner.
    expect((await learner.request.get(`/api/v1/admin/courses/${courseId}`)).status()).toBe(403);
    await context.close();
  });

  test('rejects files that are not what they claim to be', async ({ page }) => {
    const course = await createCourseViaApi(page.request, ['Intro']);
    await page.goto(`/admin/courses/${course.id}`);
    await page.getByRole('button', { name: 'Add topic to Intro' }).click();
    const topicDialog = page.getByRole('dialog', { name: 'Add a topic' });
    await topicDialog.getByLabel('Title').fill('Welcome');
    await topicDialog.getByRole('button', { name: 'Add topic' }).click();

    // Not an allowed type: refused in the browser before anything is uploaded.
    const dialog = await addResource(page, 'Welcome', 'Installer', {
      name: 'setup.exe',
      mimeType: 'application/octet-stream',
      buffer: exe,
    });
    await dialog.getByRole('button', { name: 'Upload and add' }).click();
    await expect(
      dialog.getByText('Choose a PDF, Word, PowerPoint, Excel, MP4 or WebM file.'),
    ).toBeVisible();

    // Allowed name, wrong content: the worker rejects it and says why.
    await dialog
      .getByLabel('File')
      .setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: exe });
    await dialog.getByRole('button', { name: 'Upload and add' }).click();
    await expect(dialog).toBeHidden();
    const row = resourceRow(page, 'Installer');
    await expect(row.getByText('Rejected', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(row).toContainText('The file content is not a valid .pdf file.');
    await expect(row.getByRole('link', { name: /Preview/ })).toHaveCount(0);
  });

  test('reorders modules with the keyboard', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard journeys run on desktop and tablet');
    const course = await createCourseViaApi(page.request, ['First', 'Second']);
    await page.goto(`/admin/courses/${course.id}`);
    await expect(page.getByRole('heading', { level: 1, name: course.title })).toBeVisible();
    await page.getByRole('button', { name: 'Actions for module Second' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('h3')).toHaveText(['Module 1 Second', 'Module 2 First']);
    await expect(page.getByRole('button', { name: 'Actions for module Second' })).toBeFocused();
  });
});
