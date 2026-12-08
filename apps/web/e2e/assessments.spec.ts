import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import pg from 'pg';
import {
  expect,
  expectNoAccessibilityViolations,
  expectNoHorizontalScroll,
  test,
} from './fixtures.ts';
import { ADMIN_STATE, ORIGIN_HEADER } from './support.ts';

test.use({ storageState: ADMIN_STATE });

/** A draft course with one module; course building is covered by courses.spec. */
async function courseWithModule(title: string) {
  const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query<{ id: string }>(
      `insert into courses (code, title, created_by)
       select $1, $2, id from users where email = 'first-admin@example.test'
       returning id`,
      [`E2E-${randomUUID().slice(0, 8)}`, title],
    );
    const id = rows[0]?.id;
    if (id === undefined) throw new Error('course insert failed');
    await db.query(
      `insert into modules (course_id, title, position) values ($1, 'Fire safety', 1)`,
      [id],
    );
    return id;
  } finally {
    await db.end();
  }
}

async function choose(page: Page, scope: Locator, field: RegExp, option: string) {
  await scope.getByRole('button', { name: field }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

test.describe('assessment authoring', () => {
  test('an Admin builds a pre-assessment in every format, previews, publishes and versions it', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const tag = randomUUID().slice(0, 6);
    const courseId = await courseWithModule(`Site Safety ${tag}`);

    await page.goto(`/admin/courses/${courseId}`);
    await page.getByRole('link', { name: 'Assessments', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Assessments' })).toBeVisible();
    await expect(page.getByText('No objectives yet')).toBeVisible();

    for (const statement of ['Choose the right extinguisher', 'Plan an evacuation']) {
      await page.getByRole('button', { name: 'Add objective' }).click();
      const dialog = page.getByRole('dialog', { name: 'Add an objective' });
      await dialog.getByLabel('Objective').fill(statement);
      await dialog.getByRole('button', { name: 'Add objective' }).click();
      await expect(page.getByRole('list', { name: 'Learning objectives' })).toContainText(
        statement,
      );
    }
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);

    await page.getByRole('button', { name: 'Set up Course pre-assessment' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Create draft' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Course pre-assessment' }),
    ).toBeVisible();
    await expect(page.getByText('Version 1 · Draft')).toBeVisible();
    await expect(page.getByText('Set a pass mark.')).toBeVisible();
    await expect(page.getByText('Set a time limit.')).toBeVisible();

    // Single choice
    await page.getByRole('button', { name: 'Add question' }).click();
    let dialog = page.getByRole('dialog', { name: 'Add a question' });
    await dialog
      .getByLabel('Question', { exact: true })
      .fill('Which extinguisher suits electrical fires?');
    await dialog.getByLabel('Option 1', { exact: true }).fill('CO2');
    await dialog.getByLabel('Option 2', { exact: true }).fill('Water');
    await dialog.getByText('Option 1 is correct').click();
    await dialog.getByText('Choose the right extinguisher').click();
    await expectNoAccessibilityViolations(page);
    await dialog.getByRole('button', { name: 'Add question' }).click();
    await expect(page.getByText('Question added.')).toBeVisible();

    // Multiple select, with a third option
    await page.getByRole('button', { name: 'Add question' }).click();
    dialog = page.getByRole('dialog', { name: 'Add a question' });
    await choose(page, dialog, /Format/, 'Multiple select');
    await dialog
      .getByLabel('Question', { exact: true })
      .fill('What belongs on an evacuation plan?');
    await dialog.getByRole('button', { name: 'Add option' }).click();
    await dialog.getByLabel('Option 1', { exact: true }).fill('Exits');
    await dialog.getByLabel('Option 2', { exact: true }).fill('Assembly point');
    await dialog.getByLabel('Option 3', { exact: true }).fill('Parking spaces');
    await dialog.getByText('Option 1 is correct').click();
    await dialog.getByText('Option 2 is correct').click();
    await dialog.getByLabel('Marks').fill('3');
    await dialog.getByText('Plan an evacuation').click();
    await dialog.getByRole('button', { name: 'Add question' }).click();
    await expect(page.getByText('Question added.')).toBeVisible();

    // True or false
    await page.getByRole('button', { name: 'Add question' }).click();
    dialog = page.getByRole('dialog', { name: 'Add a question' });
    await choose(page, dialog, /Format/, 'True or false');
    await dialog.getByLabel('Question', { exact: true }).fill('Fire doors may be wedged open.');
    await choose(page, dialog, /Correct answer/, 'False');
    await dialog.getByText('Plan an evacuation').click();
    await dialog.getByRole('button', { name: 'Add question' }).click();
    await expect(page.getByText('Question added.')).toBeVisible();

    // Descriptive, graded by an Admin
    await page.getByRole('button', { name: 'Add question' }).click();
    dialog = page.getByRole('dialog', { name: 'Add a question' });
    await choose(page, dialog, /Format/, 'Descriptive (marked by AI)');
    await dialog.getByLabel('Question', { exact: true }).fill('Describe your nearest exit route.');
    await dialog.getByLabel('Rubric').fill('Names both exits and the assembly point.');
    await dialog.getByLabel('Marks').fill('4');
    await dialog.getByText('Plan an evacuation').click();
    await dialog.getByRole('button', { name: 'Add question' }).click();
    await expect(page.getByText('Question added.')).toBeVisible();
    await expect(page.getByText('4 questions · 9 marks')).toBeVisible();

    // A server-side rule is shown next to the field: single choice needs one correct option.
    await page.getByRole('button', { name: 'Add question' }).click();
    dialog = page.getByRole('dialog', { name: 'Add a question' });
    await dialog.getByLabel('Question', { exact: true }).fill('Incomplete');
    await dialog.getByLabel('Option 1', { exact: true }).fill('A');
    await dialog.getByLabel('Option 2', { exact: true }).fill('B');
    await dialog.getByText('Plan an evacuation').click();
    await dialog.getByRole('button', { name: 'Add question' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Mark exactly one option as correct');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    await page.getByLabel('Pass mark (%)').fill('70');
    await page.getByLabel('Time limit (minutes)').fill('481');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByText('Use whole minutes from 1 to 480 (8 hours).')).toBeVisible();
    // Correcting the value then clicking must save: the error line keeps its space until the
    // click lands, so the button does not move under the pointer when the error leaves on blur.
    await page.getByLabel('Time limit (minutes)').fill('90');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByText('Settings saved.')).toBeVisible();
    await expect(
      page.getByText('1 hour 30 minutes from the start.', { exact: false }),
    ).toBeVisible();
    await expect(page.getByText('Before you can publish')).toBeHidden();
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);

    await page.getByRole('button', { name: 'Preview' }).click();
    const preview = page.getByRole('dialog', { name: 'Preview: Course pre-assessment' });
    await expect(preview.getByRole('radio', { name: 'CO2' })).toBeVisible();
    await expect(preview.getByRole('checkbox', { name: 'Exits' })).toBeVisible();
    await expect(preview.getByRole('textbox', { name: 'Your answer' })).toBeVisible();
    await expect(preview.getByText('Names both exits')).toBeHidden();
    await expectNoAccessibilityViolations(page);
    await preview.getByRole('button', { name: 'Close preview' }).click();

    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(
      page.getByText('Published. Learners will take this version from now on.'),
    ).toBeVisible();
    await expect(page.getByText('Version 1 · Published')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add question' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Remove' })).toBeHidden();

    await page.getByRole('button', { name: 'Create new version' }).click();
    await expect(page.getByText('Version 2 · Draft')).toBeVisible();
    await expect(page.getByText('4 questions · 9 marks')).toBeVisible();
    const history = page.getByRole('region', { name: 'Versions of this assessment' });
    await expect(history.getByRole('row')).toHaveCount(3);
    await expect(history).toContainText('Published');
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);

    // D-50: a published assessment can be deleted; its records are kept.
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Delete this assessment?' });
    await expect(confirm).toContainText('Attempts and results already recorded are kept.');
    await expectNoAccessibilityViolations(page);
    await confirm.getByRole('button', { name: 'Delete assessment' }).click();
    await expect(page).toHaveURL(/\/assessments$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Assessments' })).toBeVisible();
    // The stage is free to set up again.
    await expect(page.getByRole('button', { name: 'Set up Course pre-assessment' })).toBeVisible();
  });

  test('a post-assessment reuses the pre-assessment questions and a KRA is added', async ({
    page,
  }) => {
    const tag = randomUUID().slice(0, 6);
    const courseId = await courseWithModule(`Ladder Safety ${tag}`);
    const api = (path: string, data: object) =>
      page.request.post(`/api/v1/admin${path}`, { headers: ORIGIN_HEADER, data });

    const objective = (await (
      await api(`/courses/${courseId}/objectives`, { statement: 'Inspect a ladder' })
    ).json()) as { id: string };
    const pre = (await (
      await api(`/courses/${courseId}/assessments`, {
        stage: 'COURSE_PRE',
        title: 'Ladder check (pre)',
      })
    ).json()) as { id: string };
    await api(`/assessments/${pre.id}/items`, {
      question: { type: 'TRUE_FALSE', stem: 'A cracked rung is safe to use.', answer: false },
      marks: 2,
      objectiveIds: [objective.id],
    });
    await page.request.put(`/api/v1/admin/assessments/${pre.id}/draft`, {
      headers: ORIGIN_HEADER,
      data: { passMarkPercent: 50, pairingMode: null, timeLimitMinutes: 20 },
    });
    expect((await api(`/assessments/${pre.id}/publish`, {})).status()).toBe(200);

    await page.goto(`/admin/courses/${courseId}/assessments`);
    await expect(page.getByText('Published v1')).toBeVisible();
    await page.getByRole('button', { name: 'Set up Course post-assessment' }).click();
    await page.getByRole('dialog').getByLabel('Title').fill('Ladder check (post)');
    await page.getByRole('dialog').getByRole('button', { name: 'Create draft' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ladder check (post)' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ladder check (pre)' })).toBeVisible();

    await choose(page, page.getByRole('main'), /Pairing with the pre-assessment/, 'Same questions');
    await page.getByLabel('Pass mark (%)').fill('80');
    await page.getByLabel('Time limit (minutes)').fill('20');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByText('Settings saved.')).toBeVisible();

    await page.getByRole('button', { name: 'Copy questions from pre-assessment' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Replace the questions?' });
    await expectNoAccessibilityViolations(page);
    await confirm.getByRole('button', { name: 'Replace questions' }).click();
    await expect(page.getByText('Questions copied from the pre-assessment.')).toBeVisible();
    await expect(page.getByText('A cracked rung is safe to use.')).toBeVisible();
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByText('Version 1 · Published')).toBeVisible();

    await page.getByRole('link', { name: /^Assessments ·/ }).click();
    await page.getByRole('button', { name: 'Add benchmark' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a benchmark' });
    await dialog.getByLabel('Name').fill('Ladder safety target');
    await dialog.getByLabel('At least (%)').fill('80');
    await dialog.getByText('Key result area (KRA)').click();
    await expectNoAccessibilityViolations(page);
    await dialog.getByRole('button', { name: 'Add benchmark' }).click();
    const rules = page.getByRole('list', { name: 'Benchmarks and KRAs' });
    await expect(rules).toContainText('Ladder safety target KRA');
    await expect(rules).toContainText('Post-assessment score ≥ 80% · Whole course');
    await expectNoAccessibilityViolations(page);
    await expectNoHorizontalScroll(page);
  });

  test('a question can be written with the keyboard alone', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard journeys run on desktop and tablet');
    const tag = randomUUID().slice(0, 6);
    const courseId = await courseWithModule(`Manual Handling ${tag}`);
    await page.request.post(`/api/v1/admin/courses/${courseId}/objectives`, {
      headers: ORIGIN_HEADER,
      data: { statement: 'Lift safely' },
    });
    const created = await page.request.post(`/api/v1/admin/courses/${courseId}/assessments`, {
      headers: ORIGIN_HEADER,
      data: { stage: 'COURSE_PRE', title: 'Lifting check' },
    });
    const { id } = (await created.json()) as { id: string };

    await page.goto(`/admin/courses/${courseId}/assessments/${id}`);
    await page.getByRole('button', { name: 'Add question' }).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Add a question' });
    await expect(dialog.getByLabel('Question', { exact: true })).toBeFocused();
    await page.keyboard.type('Bend your knees when lifting.');

    await dialog.getByRole('button', { name: /Format/ }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.type('True');
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: /Correct answer/ }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.type('True');
    await page.keyboard.press('Enter');
    await dialog.getByRole('checkbox', { name: 'Lift safely' }).focus();
    await page.keyboard.press('Space');
    await dialog.getByRole('button', { name: 'Add question' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Question added.')).toBeVisible();
    await expect(page.getByText('Correct answer: True')).toBeVisible();
    await expectNoAccessibilityViolations(page);
  });
});
