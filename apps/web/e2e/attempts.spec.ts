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

const co2 = option('CO2', true);
const extinguisher: QuestionContent = {
  type: 'SINGLE_CHOICE',
  stem: 'Which extinguisher suits electrical fires?',
  options: [co2, option('Water')],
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
    // D-13 revised: until the pre-assessment is submitted only it is shown, not the modules.
    const content = l.getByRole('complementary', { name: 'Course content' });
    await expect(l.getByRole('heading', { level: 2, name: 'Starting point' })).toBeVisible();
    await expect(content).toContainText('Submit the pre-assessment to see the 1 module');
    await expect(content.getByRole('button', { name: /Module 1: Fire safety/ })).toHaveCount(0);
    await expect(content).not.toContainText('Final check');
    await expectNoAccessibilityViolations(l);
    await expectNoHorizontalScroll(l);

    await l.getByRole('link', { name: 'Start assessment Starting point' }).click();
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
    await expect(content.getByRole('button', { name: /Module 1: Fire safety/ })).toBeVisible();
    // No required lessons in this course, so the final assessment opens straight away.
    await expect(l.getByRole('link', { name: 'Start assessment Final check' })).toBeVisible();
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
    await expect(l.getByText(/Your written answers are being marked/)).toBeVisible();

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

test.describe('progress and performance', () => {
  test('a learner marks materials complete and an Admin reviews progress, change and benchmarks', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const tag = randomUUID().slice(0, 6);
    const title = `Fire Wardens ${tag}`;
    const { courseId, objectiveId } = await publishedCourse(page.request, title);
    const [file] = await sql<{ id: string }>(
      `insert into file_objects (storage_key, original_filename, mime_type, size_bytes, status, uploaded_by)
       select $1, 'Wardens.pdf', 'application/pdf', 10, 'AVAILABLE', id from users
       where email = 'first-admin@example.test' returning id`,
      [`e2e/${randomUUID()}`],
    );
    await sql(
      `insert into learning_resources (topic_id, file_object_id, title, kind, position)
       select t.id, $2, 'Warden duties', 'PDF', 1 from topics t
       join modules m on m.id = t.module_id where m.course_id = $1`,
      [courseId, file?.id],
    );
    const pre = await publish(
      page.request,
      courseId,
      'COURSE_PRE',
      'Warden basics',
      [extinguisher],
      objectiveId,
    );
    const post = await publish(
      page.request,
      courseId,
      'COURSE_POST',
      'Warden check',
      [extinguisher],
      objectiveId,
    );
    await api(page.request, 'post', `/api/v1/admin/courses/${courseId}/benchmarks`, {
      name: 'Warden standard',
      isKra: true,
      metric: 'POST_SCORE',
      threshold: 50,
    });
    const learner = await enrolledLearner(browser, page.request, testInfo, courseId, 'Rae Learner');
    const l = learner.page;
    /** Takes an assessment through the API; the attempt screens are covered above. */
    const take = async (assessmentId: string, optionId?: string) => {
      const view = await api<{ attempt: { id: string; items: { id: string }[] } }>(
        l.request,
        'post',
        `/api/v1/learner/assessments/${assessmentId}/attempts`,
      );
      if (optionId !== undefined) {
        await api(
          l.request,
          'put',
          `/api/v1/learner/attempts/${view.attempt.id}/responses/${view.attempt.items[0]?.id ?? ''}`,
          {
            answer: { type: 'SINGLE_CHOICE', optionId },
          },
        );
      }
      await api(l.request, 'post', `/api/v1/learner/attempts/${view.attempt.id}/submit`);
    };

    await l.goto(`/learner/courses/${courseId}`);
    const progress = l.getByRole('region', { name: 'Your progress' });
    await expect(progress).toContainText('0 of 3 done · 0%');
    await take(pre); // blank: 0 of 1
    await l.reload();
    await expect(progress).toContainText('1 of 3 done · 33%');
    // The reload keeps the pre-assessment on screen; the lesson is opened from the list.
    await l
      .getByRole('complementary', { name: 'Course content' })
      .getByRole('link', { name: /Warden duties/ })
      .click();
    const done = l.getByRole('checkbox', { name: 'Completed: Warden duties' });
    await expect(done).not.toBeChecked();
    // Keyboard: Space toggles the checkbox.
    await done.focus();
    await l.keyboard.press('Space');
    await expect(progress).toContainText('2 of 3 done · 66%');
    await expect(
      l
        .getByRole('complementary', { name: 'Course content' })
        .getByRole('button', { name: /Module 1: Fire safety 1 \/ 1 done/ }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(l);
    await expectNoHorizontalScroll(l);
    await l.reload();
    await expect(done).toBeChecked();

    await page.goto(`/admin/courses/${courseId}`);
    await page.getByRole('link', { name: 'Performance', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Performance' })).toBeVisible();
    const learners = page.getByRole('region', { name: /^Learners:/ });
    const row = learners.getByRole('row', { name: /Rae Learner/ });
    await expect(row).toContainText('66%');
    await expect(row).toContainText('0.00%');
    await expect(
      page.getByRole('region', { name: /^Benchmarks and KRAs: how many/ }),
    ).toContainText('0 of 0 measured');
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);

    // A batch with nobody in it.
    const batchName = `Night shift ${tag}`;
    await api(page.request, 'post', '/api/v1/admin/batches', { name: batchName });
    await page.reload();
    await page.getByRole('button', { name: / Batch$/ }).click();
    await page.getByRole('option', { name: batchName, exact: true }).click();
    await expect(page.getByText('Nobody in this batch is enrolled on this course.')).toBeVisible();
    await page.getByRole('button', { name: / Batch$/ }).click();
    await page.getByRole('option', { name: 'All batches', exact: true }).click();

    await take(post, co2.id); // 1 of 1
    await page.reload();
    await row.getByRole('link', { name: 'Rae Learner' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Rae Learner' })).toBeVisible();
    await expect(page.getByRole('region', { name: /scores and the change/ })).toContainText(
      '+100.00 points',
    );
    const objectives = page.getByRole('region', { name: /Score per learning objective/ });
    await expect(objectives).toContainText('Use the right extinguisher');
    await expect(objectives).toContainText('Strong');
    const rules = page.getByRole('region', { name: 'Benchmarks and KRAs for this learner' });
    await expect(rules).toContainText('Post-assessment score ≥ 50% · Whole course');
    await expect(rules).toContainText('Met');
    // AI is switched off in this environment (S7.5): the reason is shown and nothing is sent.
    const ai = page.getByRole('region', { name: 'AI analysis' });
    await expect(ai).toContainText('AI analysis is switched off for this environment.');
    await expect(ai.getByRole('button', { name: 'Generate AI analysis' })).toBeDisabled();
    await expect(ai).toContainText('No analysis yet.');
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
    await l.reload();
    await expect(progress).toBeVisible();
    await expect(l.getByRole('heading', { name: 'Study suggestions' })).toHaveCount(0);

    // A finished analysis as the worker stores it (no provider is called in E2E); D-05 review.
    const enrolmentId = new URL(page.url()).pathname.split('/').at(-1) ?? '';
    await sql(
      `insert into ai_analyses (enrolment_id, status, completed_at, model, prompt_version, insight)
       values ($1, 'PENDING_REVIEW', now(), 'claude-haiku-5-5', 'v1', $2)`,
      [
        enrolmentId,
        JSON.stringify({
          summary: 'You chose the right extinguisher every time.',
          strengths: ['Choosing extinguishers'],
          weaknesses: [],
          recommendations: ['Revisit the warden duties notes'],
        }),
      ],
    );
    await page.reload();
    await expect(ai).toContainText('Waiting for your review');
    await expect(ai).toContainText('You chose the right extinguisher every time.');
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
    await ai.getByRole('button', { name: 'Approve' }).click();
    await expect(
      page.getByText('Approved. The learner can now see it on their course page.'),
    ).toBeVisible();
    await expect(ai).toContainText('The learner can see it.');
    await l.reload();
    // Shown on the Overview tab (open by default) and on Results.
    const suggestions = l.getByRole('region', { name: 'Study suggestions' });
    await expect(suggestions).toContainText('Revisit the warden duties notes');
    await l.getByRole('tab', { name: 'Results' }).click();
    await expect(suggestions).toContainText('checked by an administrator');
    await expect(suggestions).toContainText('Revisit the warden duties notes');
    await expectNoAccessibilityViolations(l);
    await expectNoHorizontalScroll(l);
    await learner.context.close();
  });
});

test.describe('dashboards and certificates', () => {
  test('a learner earns and downloads a certificate, anyone can check it, and an Admin sees it on the dashboard', async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const tag = randomUUID().slice(0, 6);
    const title = `First Aid ${tag}`;
    const { courseId, objectiveId } = await publishedCourse(page.request, title);
    const [file] = await sql<{ id: string }>(
      `insert into file_objects (storage_key, original_filename, mime_type, size_bytes, status, uploaded_by)
       select $1, 'Aid.pdf', 'application/pdf', 10, 'AVAILABLE', id from users
       where email = 'first-admin@example.test' returning id`,
      [`e2e/${randomUUID()}`],
    );
    await sql(
      `insert into learning_resources (topic_id, file_object_id, title, kind, position)
       select t.id, $2, 'Recovery position', 'PDF', 1 from topics t
       join modules m on m.id = t.module_id where m.course_id = $1`,
      [courseId, file?.id],
    );
    const post = await publish(
      page.request,
      courseId,
      'COURSE_POST',
      'First aid check',
      [extinguisher],
      objectiveId,
    );
    const learner = await enrolledLearner(browser, page.request, testInfo, courseId, 'Kit Learner');
    const l = learner.page;

    // The learner dashboard before anything is done.
    await l.goto('/learner/courses');
    const card = l.getByRole('listitem').filter({ hasText: title });
    await expect(card).toContainText('Progress 0% · 0 of 2 done');
    // D-13 revised: the post-assessment opens once the required lesson is complete.
    await expect(card).toContainText('No assessments to take right now');
    await expectNoAccessibilityViolations(l);
    await expectNoHorizontalScroll(l);
    await card.getByRole('link', { name: title }).click();
    await l.getByRole('checkbox', { name: 'Completed: Recovery position' }).focus();
    await l.keyboard.press('Space');
    await expect(l.getByRole('region', { name: 'Your progress' })).toContainText('1 of 2 done');

    // Pass the post-assessment through the API (attempt screens are covered above).
    const view = await api<{ attempt: { id: string; items: { id: string }[] } }>(
      l.request,
      'post',
      `/api/v1/learner/assessments/${post}/attempts`,
    );
    await api(
      l.request,
      'put',
      `/api/v1/learner/attempts/${view.attempt.id}/responses/${view.attempt.items[0]?.id ?? ''}`,
      { answer: { type: 'SINGLE_CHOICE', optionId: co2.id } },
    );
    await api(l.request, 'post', `/api/v1/learner/attempts/${view.attempt.id}/submit`);

    // The course summary as the worker stores it once the course is finished (D-05 revised; no
    // provider is called in E2E), suggesting another published course.
    const nextTitle = `Manual Handling ${tag}`;
    const { courseId: nextId } = await publishedCourse(page.request, nextTitle);
    const [nextCourse] = await sql<{ code: string }>(`select code from courses where id = $1`, [
      nextId,
    ]);
    await sql(
      `insert into ai_analyses (enrolment_id, trigger_attempt_id, status, completed_at, reviewed_at, model, prompt_version, insight)
       select enrolment_id, id, 'APPROVED', now(), now(), 'claude-haiku-5-5', 'v3', $2 from attempts where id = $1`,
      [
        view.attempt.id,
        JSON.stringify({
          summary: 'You moved from guessing to choosing the right first aid steps.',
          strengths: ['The recovery position'],
          weaknesses: [],
          recommendations: [],
          nextCourses: [{ code: nextCourse?.code, reason: 'Lifting safely builds on first aid.' }],
        }),
      ],
    );

    await l.reload();
    const summary = l.getByRole('region', { name: 'Your course summary' });
    await expect(summary).toContainText('You moved from guessing');
    await expect(summary).toContainText('not been checked by an administrator');
    await expect(summary.getByRole('link', { name: nextTitle })).toBeVisible();
    await l.getByRole('tab', { name: 'Results' }).click();
    const results = l.getByRole('region', { name: 'Your results' });
    await expect(results).toContainText('Use the right extinguisher');
    await expect(results).toContainText('Strength');
    await l.getByRole('tab', { name: 'Certificate' }).click();
    const certificate = l.getByRole('region', { name: /^Certificate/ });
    await expect(certificate).toContainText('Issued');
    const reference = /EL(-[0-9A-Z]{4}){3}/.exec((await certificate.textContent()) ?? '')?.[0];
    expect(reference).toBeDefined();
    const download = l.waitForEvent('download');
    await certificate.getByRole('link', { name: 'Download certificate (PDF)' }).click();
    expect((await download).suggestedFilename()).toBe(`certificate-${reference ?? ''}.pdf`);
    await expectNoAccessibilityViolations(l);
    await expectNoHorizontalScroll(l);
    await l.goto('/learner/courses');
    await expect(card).toContainText('Certificate issued');
    await expect(card).toContainText('No assessments to take right now');
    const recommended = l.getByRole('region', { name: 'Recommended next courses' });
    await expect(recommended).toContainText('Lifting safely builds on first aid.');
    await expect(recommended.getByRole('link', { name: nextTitle })).toBeVisible();
    await expectNoAccessibilityViolations(l);
    await expectNoHorizontalScroll(l);

    // Public check, signed out (D-25).
    const visitorContext = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const visitor = await visitorContext.newPage();
    await visitor.goto('/verify');
    await visitor.getByLabel('Certificate reference').fill((reference ?? '').toLowerCase());
    await visitor.getByRole('button', { name: 'Check' }).click();
    const checked = visitor.getByRole('region', { name: /^Certificate EL-/ });
    await expect(checked).toContainText('Valid');
    await expect(checked).toContainText('Kit Learner');
    await expect(checked).toContainText(title);
    await expect(checked).not.toContainText('@');
    await expectNoAccessibilityViolations(visitor);
    await expectNoHorizontalScroll(visitor);
    await visitor.goto('/verify/EL-0000-0000-0000');
    await expect(visitor.getByText('No certificate has the reference')).toBeVisible();

    // Admin dashboard and revocation.
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    const row = page
      .getByRole('region', { name: /^Courses:/ })
      .getByRole('row', { name: new RegExp(title) });
    await expect(row).toContainText('100.00%');
    await expect(row).toContainText('1 of 1');
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
    await row.getByRole('link', { name: title }).click();
    await page.getByRole('link', { name: 'Kit Learner' }).click();
    const section = page.getByRole('region', { name: 'Certificate' });
    await expect(section).toContainText(reference ?? '');
    await section.getByRole('button', { name: 'Revoke…' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Revoke this certificate?' });
    await dialog.getByLabel('Reason').fill('Recorded against the wrong learner');
    await expectNoAccessibilityViolations(page);
    await dialog.getByRole('button', { name: 'Revoke certificate' }).click();
    await expect(section).toContainText('Revoked');
    await expect(section).toContainText('Recorded against the wrong learner');
    await visitor.goto(`/verify/${reference ?? ''}`);
    await expect(checked).toContainText('Revoked');
    await l.reload();
    await expect(card).toContainText('Certificate revoked');
    await visitorContext.close();
    await learner.context.close();
  });
});
