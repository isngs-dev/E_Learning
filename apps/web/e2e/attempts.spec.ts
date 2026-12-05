import { randomUUID } from 'node:crypto';
import type { QuestionContent } from '@elearning/contracts';
import type { APIRequestContext, Browser, TestInfo } from '@playwright/test';
import pg from 'pg';
import {
  expect,
  expectNoAccessibilityViolations,
  expectNoHorizontalScroll,
  test,
} from './fixtures.ts';
import { ADMIN_STATE, createLearner, ORIGIN_HEADER, signInViaApi } from './support.ts';

test.use({ storageState: ADMIN_STATE });

async function sql<T extends object>(text: string, values: unknown[]): Promise<T[]> {
  const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
  try {
    return (await db.query<T>(text, values)).rows;
  } finally {
    await db.end();
  }
}

async function api<T>(
  admin: APIRequestContext,
  method: 'post' | 'put',
  url: string,
  data?: object,
) {
  const res = await admin[method](url, { headers: ORIGIN_HEADER, ...(data && { data }) });
  expect(res.ok(), await res.text()).toBe(true);
  return (await res.json()) as T;
}

const option = (text: string, isCorrect = false) => ({ id: randomUUID(), text, isCorrect });

/** A published course with one module and topic; authoring is covered by other specs. */
async function publishedCourse(admin: APIRequestContext, title: string) {
  const [course] = await sql<{ id: string }>(
    `insert into courses (code, title, status, published_at, created_by)
     select $1, $2, 'PUBLISHED', now(), id from users where email = 'first-admin@example.test'
     returning id`,
    [`E2E-${randomUUID().slice(0, 8)}`, title],
  );
  if (course === undefined) throw new Error('course insert failed');
  const [mod] = await sql<{ id: string }>(
    `insert into modules (course_id, title, position) values ($1, 'Fire safety', 1) returning id`,
    [course.id],
  );
  await sql(`insert into topics (module_id, title, position) values ($1, 'Extinguishers', 1)`, [
    mod?.id,
  ]);
  const objective = await api<{ id: string }>(
    admin,
    'post',
    `/api/v1/admin/courses/${course.id}/objectives`,
    { statement: 'Use the right extinguisher' },
  );
  return { courseId: course.id, objectiveId: objective.id };
}

async function publish(
  admin: APIRequestContext,
  courseId: string,
  stage: 'COURSE_PRE' | 'COURSE_POST',
  title: string,
  questions: QuestionContent[],
  objectiveId: string,
  timeLimitMinutes = 30,
) {
  const a = await api<{ id: string }>(
    admin,
    'post',
    `/api/v1/admin/courses/${courseId}/assessments`,
    {
      stage,
      moduleId: null,
      title,
    },
  );
  for (const question of questions) {
    await api(admin, 'post', `/api/v1/admin/assessments/${a.id}/items`, {
      question,
      marks: question.type === 'DESCRIPTIVE' ? 4 : 1,
      objectiveIds: [objectiveId],
    });
  }
  await api(admin, 'put', `/api/v1/admin/assessments/${a.id}/draft`, {
    passMarkPercent: 50,
    pairingMode: stage === 'COURSE_POST' ? 'EQUIVALENT_OBJECTIVES' : null,
    timeLimitMinutes,
  });
  await api(admin, 'post', `/api/v1/admin/assessments/${a.id}/publish`);
  return a.id;
}

async function enrolledLearner(
  browser: Browser,
  admin: APIRequestContext,
  testInfo: TestInfo,
  courseId: string,
  name: string,
) {
  const account = await createLearner(admin, testInfo, name);
  await sql(
    `insert into enrolments (course_id, learner_id, enrolled_by)
     select $1, l.id, a.id from users l, users a
     where l.email = $2 and a.email = 'first-admin@example.test'`,
    [courseId, account.email],
  );
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await signInViaApi(page, account.email, account.password);
  return { page, context, ...account };
}

const extinguisher: QuestionContent = {
  type: 'SINGLE_CHOICE',
  stem: 'Which extinguisher suits electrical fires?',
  options: [option('CO2', true), option('Water')],
};

test.describe('taking assessments', () => {
  test('a learner unlocks content with the pre-assessment, answers by keyboard and sees the result', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const tag = randomUUID().slice(0, 6);
    const { courseId, objectiveId } = await publishedCourse(page.request, `Fire Safety ${tag}`);
    await publish(
      page.request,
      courseId,
      'COURSE_PRE',
      'Starting point',
      [extinguisher, { type: 'TRUE_FALSE', stem: 'Fire doors may be wedged open.', answer: false }],
      objectiveId,
    );
    await publish(
      page.request,
      courseId,
      'COURSE_POST',
      'Final check',
      [extinguisher],
      objectiveId,
    );
    const learner = await enrolledLearner(browser, page.request, testInfo, courseId, 'Kim Learner');
    const l = learner.page;

    await l.goto(`/learner/courses/${courseId}`);
    await expect(l.getByText('Submit “Starting point” first.').first()).toBeVisible();
    await expect(l.getByRole('heading', { name: 'Extinguishers' })).toHaveCount(0);
    await expect(l.getByRole('list', { name: 'After the modules' })).toContainText('Locked');
    await expectNoAccessibilityViolations(l);
    await expectNoHorizontalScroll(l);

    await l.getByRole('link', { name: 'Start Starting point' }).click();
    await expect(l.getByRole('heading', { level: 1, name: 'Starting point' })).toBeVisible();
    await expect(
      l.getByText('Time limit: 30 minutes, counted from when you start.', { exact: false }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(l);
    await l.getByRole('button', { name: 'Start assessment' }).press('Enter');
    await expect(l.getByRole('heading', { name: 'Attempt 1' })).toBeVisible();
    await expect(l.getByRole('timer', { name: 'Time left' })).toHaveText(/^(30:00|29:5\d)$/);

    // Keyboard only: arrow keys move within a radio group; Space chooses.
    await l.getByRole('radio', { name: 'Water' }).focus();
    await l.keyboard.press('ArrowUp');
    await expect(l.getByRole('radio', { name: 'CO2' })).toBeChecked();
    await l.getByRole('radio', { name: 'True' }).focus();
    await l.keyboard.press('Space');
    await expect(l.getByRole('radio', { name: 'True' })).toBeChecked();
    await expect(l.getByText(/All answers saved at/)).toBeVisible();
    await expectNoAccessibilityViolations(l);
    await expectNoHorizontalScroll(l);

    // Leaving and returning keeps the answers.
    await l.reload();
    await expect(l.getByRole('radio', { name: 'CO2' })).toBeChecked();
    await expect(l.getByRole('radio', { name: 'True' })).toBeChecked();

    await l.getByRole('button', { name: 'Submit answers' }).press('Enter');
    const dialog = l.getByRole('dialog', { name: 'Submit your answers?' });
    await expect(dialog).toContainText('You have answered every question.');
    await expectNoAccessibilityViolations(l);
    await dialog.getByRole('button', { name: 'Submit answers' }).press('Enter');
    await expect(l.getByText('Your answers have been submitted.')).toBeVisible();
    await expect(l.getByRole('heading', { name: 'Your result' })).toBeFocused();
    await expect(l.getByText('1 of 2 marks · 50.00%')).toBeVisible();
    await expect(l.getByText('Passed', { exact: true })).toBeVisible();
    await expect(l.getByText('Correct answers are not shown.', { exact: false })).toBeVisible();
    await expectNoAccessibilityViolations(l);

    await l.getByRole('link', { name: `Fire Safety ${tag}` }).click();
    await expect(l.getByRole('heading', { name: 'Extinguishers' })).toBeVisible();
    await expect(l.getByRole('link', { name: 'Start Final check' })).toBeVisible();
    await expectNoAccessibilityViolations(l);
    await learner.context.close();
  });

  test('an Admin grades a descriptive answer, then allows another attempt', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const tag = randomUUID().slice(0, 6);
    const { courseId, objectiveId } = await publishedCourse(page.request, `First Aid ${tag}`);
    const assessmentId = await publish(
      page.request,
      courseId,
      'COURSE_PRE',
      `Baseline ${tag}`,
      [
        extinguisher,
        {
          type: 'DESCRIPTIVE',
          stem: 'Describe the evacuation route.',
          rubric: 'Names both exits.',
        },
      ],
      objectiveId,
    );
    const learner = await enrolledLearner(browser, page.request, testInfo, courseId, 'Ash Learner');
    const l = learner.page;

    await l.goto(`/learner/courses/${courseId}/assessments/${assessmentId}`);
    await l.getByRole('button', { name: 'Start assessment' }).click();
    await l.getByRole('radio', { name: 'CO2' }).check();
    await l
      .getByLabel('Your answer to question 2')
      .fill('Out of the front door, or the back stairs.');
    await l.getByLabel('Your answer to question 2').blur();
    await expect(l.getByText(/All answers saved at/)).toBeVisible();
    await l.getByRole('button', { name: 'Submit answers' }).click();
    await l
      .getByRole('dialog', { name: 'Submit your answers?' })
      .getByRole('button', { name: 'Submit answers' })
      .click();
    await expect(l.getByText(/Your result appears here when grading is finished/)).toBeVisible();

    await page.goto('/admin/grading');
    await expect(page.getByRole('heading', { level: 1, name: 'Grading' })).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
    await page.getByRole('link', { name: `Grade Ash Learner’s Baseline ${tag}` }).click();
    await expect(page.getByText('Out of the front door, or the back stairs.')).toBeVisible();
    await expect(page.getByText('Rubric: Names both exits.')).toBeVisible();
    await expect(page.getByText(/1 of 1 mark/)).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);

    await page.getByLabel('Marks for question 2').fill('9');
    await page.getByRole('button', { name: 'Save grades' }).click();
    await expect(page.getByText('Enter whole marks from 0 to 4.')).toBeVisible();
    await page.getByLabel('Marks for question 2').fill('3');
    await page.getByLabel('Comment for question 2 (optional)').fill('Mention the assembly point.');
    await page.getByRole('button', { name: 'Save grades' }).click();
    await expect(page.getByText('Grades saved. The learner can now see the result.')).toBeVisible();
    await expect(page.getByText('4 of 5 marks · 80.00% · Passed')).toBeVisible();

    await l.reload();
    await expect(l.getByText('4 of 5 marks · 80.00%')).toBeVisible();

    await page.getByRole('link', { name: 'Open the assessment' }).click();
    const attempts = page.getByRole('region', { name: 'Attempts', exact: true });
    await expect(attempts).toContainText('Ash Learner');
    await expectNoAccessibilityViolations(page);
    await attempts.getByRole('button', { name: 'Actions for Ash Learner, attempt 1' }).click();
    await page.getByRole('menuitem', { name: 'Allow another attempt' }).click();
    await page
      .getByRole('dialog', { name: 'Allow Ash Learner another attempt?' })
      .getByRole('button', { name: 'Allow another attempt' })
      .click();
    await expect(page.getByText('Ash Learner can take one more attempt.')).toBeVisible();

    await l.reload();
    await expect(l.getByText('New attempt available')).toBeVisible();
    await expect(l.getByRole('button', { name: 'Start new attempt' })).toBeVisible();
    await learner.context.close();
  });

  test('when the time limit runs out, the saved answers are submitted', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(90_000);
    const tag = randomUUID().slice(0, 6);
    const { courseId, objectiveId } = await publishedCourse(page.request, `Ladders ${tag}`);
    const assessmentId = await publish(
      page.request,
      courseId,
      'COURSE_PRE',
      `Quick check ${tag}`,
      [extinguisher, { type: 'TRUE_FALSE', stem: 'Fire doors may be wedged open.', answer: false }],
      objectiveId,
      1,
    );
    const learner = await enrolledLearner(browser, page.request, testInfo, courseId, 'Lee Learner');
    const l = learner.page;
    // The browser clock is moved forward; the server's own deadline is covered by API tests.
    await l.clock.install();

    await l.goto(`/learner/courses/${courseId}/assessments/${assessmentId}`);
    await expect(
      l.getByText('Time limit: 1 minute, counted from when you start.', { exact: false }),
    ).toBeVisible();
    await l.getByRole('button', { name: 'Start assessment' }).click();
    const timer = l.getByRole('timer', { name: 'Time left' });
    await expect(timer).toHaveText(/^(01:00|00:5\d)$/);
    await expect(l.getByText('Less than 1 minute left.')).toBeVisible();
    await l.getByRole('radio', { name: 'CO2' }).check();
    await expect(l.getByText(/All answers saved at/)).toBeVisible();
    await expectNoAccessibilityViolations(l);
    await expectNoHorizontalScroll(l);

    await l.clock.fastForward('01:05');
    await expect(l.getByText('Your saved answers have been submitted.')).toBeVisible();
    await expect(l.getByRole('heading', { name: 'Your result' })).toBeFocused();
    await expect(l.getByText('1 of 2 marks · 50.00%')).toBeVisible();
    await expectNoAccessibilityViolations(l);
    await learner.context.close();
  });
});
