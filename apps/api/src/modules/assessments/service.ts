import {
  DEFAULT_POLICY,
  isPostStage,
  MAX_QUESTIONS,
  type AdminAssessment,
  type AssessmentItem,
  type AssessmentItemInputSchema,
  type AssessmentStage,
  type Benchmark,
  type BenchmarkInputSchema,
  type CourseAssessments,
  type CreateAssessmentRequestSchema,
  type DraftSettingsRequest,
  type Objective,
  type ObjectiveInputSchema,
  type PairingMode,
} from '@elearning/contracts';
import { and, asc, desc, eq, inArray, isNull, max, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { z } from 'zod';
import type { Database, Db } from '../../db/client.ts';
import {
  assessmentItemObjectives,
  assessmentItems,
  assessments,
  assessmentVersions,
  benchmarks,
  courses,
  learningObjectives,
  modules,
} from '../../db/schema/index.ts';
import { AppError, type FieldError } from '../../lib/errors.ts';
import { isUniqueViolation } from '../../lib/sql.ts';
import { recordAudit } from '../audit/record.ts';
import type { Actor } from '../courses/service.ts';
import { publishProblems, type CheckItem } from './publish-check.ts';

type ObjectiveInput = z.infer<typeof ObjectiveInputSchema>;
type CreateAssessmentRequest = z.infer<typeof CreateAssessmentRequestSchema>;
type ItemInput = z.infer<typeof AssessmentItemInputSchema>;
type BenchmarkInput = z.infer<typeof BenchmarkInputSchema>;
type Assessment = typeof assessments.$inferSelect;
type Version = typeof assessmentVersions.$inferSelect;

const NOT_FOUND = new AppError(404, 'not-found', 'This item does not exist.');
const NO_DRAFT = new AppError(
  409,
  'no-draft',
  'This version is published and can’t be changed. Create a new version first.',
);

async function requireCourse(db: Db, courseId: string) {
  const [course] = await db
    .select({ id: courses.id, code: courses.code, title: courses.title })
    .from(courses)
    .where(eq(courses.id, courseId))
    .for('share');
  if (course === undefined) throw NOT_FOUND;
  return course;
}

// ---------------------------------------------------------------------------
// Learning objectives
// ---------------------------------------------------------------------------

const toObjective = (o: typeof learningObjectives.$inferSelect): Objective => ({
  id: o.id,
  statement: o.statement,
  status: o.archivedAt === null ? 'ACTIVE' : 'ARCHIVED',
});

export async function listObjectives(db: Db, courseId: string) {
  await requireCourse(db, courseId);
  const rows = await db
    .select()
    .from(learningObjectives)
    .where(eq(learningObjectives.courseId, courseId))
    .orderBy(asc(learningObjectives.createdAt), asc(learningObjectives.id));
  return { items: rows.map(toObjective) };
}

export async function createObjective(
  database: Database,
  actor: Actor,
  courseId: string,
  input: ObjectiveInput,
) {
  return database.transaction(async ({ db }) => {
    await requireCourse(db, courseId);
    const [created] = await db
      .insert(learningObjectives)
      .values({ courseId, statement: input.statement })
      .returning();
    if (created === undefined) throw new Error('insert failed');
    await recordAudit(db, actor, {
      action: 'objective.created',
      entityType: 'learning_objective',
      entityId: created.id,
      metadata: { courseId },
    });
    return toObjective(created);
  });
}

export async function updateObjective(
  database: Database,
  actor: Actor,
  id: string,
  input: ObjectiveInput | { archived: boolean },
) {
  return database.transaction(async ({ db }) => {
    const change =
      'archived' in input
        ? {
            archivedAt: input.archived
              ? sql`coalesce(${learningObjectives.archivedAt}, now())`
              : null,
          }
        : { statement: input.statement };
    const [updated] = await db
      .update(learningObjectives)
      .set(change)
      .where(eq(learningObjectives.id, id))
      .returning();
    if (updated === undefined) throw NOT_FOUND;
    await recordAudit(db, actor, {
      action:
        'archived' in input
          ? `objective.${input.archived ? 'archived' : 'reactivated'}`
          : 'objective.updated',
      entityType: 'learning_objective',
      entityId: id,
      metadata: { courseId: updated.courseId },
    });
    return toObjective(updated);
  });
}

/** 422 unless every id is a live objective of the course; locks them against archiving. */
async function requireLiveObjectives(db: Db, courseId: string, ids: readonly string[]) {
  const found = await db
    .select({ id: learningObjectives.id })
    .from(learningObjectives)
    .where(
      and(
        inArray(learningObjectives.id, [...ids]),
        eq(learningObjectives.courseId, courseId),
        isNull(learningObjectives.archivedAt),
      ),
    )
    .for('share');
  if (found.length !== ids.length) {
    throw new AppError(422, 'invalid-objectives', 'Choose active objectives from this course.', [
      { path: '/objectiveIds', message: 'Choose active objectives from this course.' },
    ]);
  }
}

// ---------------------------------------------------------------------------
// Reading assessments
// ---------------------------------------------------------------------------

/** The stage an assessment is paired with: pre ↔ post at the same level. */
const COUNTERPART: Record<AssessmentStage, AssessmentStage> = {
  COURSE_PRE: 'COURSE_POST',
  COURSE_POST: 'COURSE_PRE',
  MODULE_PRE: 'MODULE_POST',
  MODULE_POST: 'MODULE_PRE',
};

async function counterpartOf(db: Db, a: Assessment) {
  const [found] = await db
    .select({ id: assessments.id, title: assessments.title })
    .from(assessments)
    .where(
      and(
        eq(assessments.courseId, a.courseId),
        eq(assessments.stage, COUNTERPART[a.stage]),
        a.moduleId === null ? isNull(assessments.moduleId) : eq(assessments.moduleId, a.moduleId),
        isNull(assessments.archivedAt),
      ),
    );
  if (found === undefined) return null;
  const [published] = await db
    .select()
    .from(assessmentVersions)
    .where(
      and(
        eq(assessmentVersions.assessmentId, found.id),
        eq(assessmentVersions.status, 'PUBLISHED'),
      ),
    );
  return { ...found, published: published ?? null };
}

async function versionSummaries(db: Db, assessmentIds: string[]) {
  if (assessmentIds.length === 0) return [];
  const rows = await db
    .select({
      id: assessmentVersions.id,
      assessmentId: assessmentVersions.assessmentId,
      versionNo: assessmentVersions.versionNo,
      status: assessmentVersions.status,
      publishedAt: assessmentVersions.publishedAt,
      questionCount: sql<number>`count(${assessmentItems.id})::int`,
      totalMarks: sql<number>`coalesce(sum(${assessmentItems.marks}), 0)::int`,
    })
    .from(assessmentVersions)
    .leftJoin(assessmentItems, eq(assessmentItems.assessmentVersionId, assessmentVersions.id))
    .where(inArray(assessmentVersions.assessmentId, assessmentIds))
    .groupBy(assessmentVersions.id)
    .orderBy(desc(assessmentVersions.versionNo));
  return rows.map((v) => ({ ...v, publishedAt: v.publishedAt?.toISOString() ?? null }));
}

async function versionItems(db: Db, versionId: string): Promise<AssessmentItem[]> {
  const items = await db
    .select()
    .from(assessmentItems)
    .where(eq(assessmentItems.assessmentVersionId, versionId))
    .orderBy(asc(assessmentItems.position));
  const links =
    items.length === 0
      ? []
      : await db
          .select()
          .from(assessmentItemObjectives)
          .where(
            inArray(
              assessmentItemObjectives.itemId,
              items.map((i) => i.id),
            ),
          );
  return items.map((i) => ({
    id: i.id,
    questionId: i.questionId,
    position: i.position,
    marks: i.marks,
    objectiveIds: links
      .filter((l) => l.itemId === i.id)
      .map((l) => l.objectiveId)
      .sort(),
    question: i.content,
  }));
}

async function draftProblems(
  db: Db,
  a: Assessment,
  draft: Version,
  items: AssessmentItem[],
  counterpart: Awaited<ReturnType<typeof counterpartOf>>,
): Promise<FieldError[]> {
  const objectives = await db
    .select()
    .from(learningObjectives)
    .where(eq(learningObjectives.courseId, a.courseId));
  let moduleLive = true;
  if (a.moduleId !== null) {
    const [m] = await db
      .select({ id: modules.id })
      .from(modules)
      .where(and(eq(modules.id, a.moduleId), isNull(modules.archivedAt)));
    moduleLive = m !== undefined;
  }
  let pairing: Parameters<typeof publishProblems>[0]['pairing'] = null;
  if (isPostStage(a.stage) && counterpart !== null) {
    pairing = {
      mode: draft.pairingMode ?? 'EQUIVALENT_OBJECTIVES',
      preItems:
        counterpart.published === null ? null : await versionItems(db, counterpart.published.id),
    };
  }
  return publishProblems({
    passMarkPercent: draft.passMarkPercent,
    timeLimitMinutes: draft.policy.timeLimitMinutes,
    items: items satisfies CheckItem[],
    objectives: new Map(
      objectives.map((o) => [o.id, { statement: o.statement, archived: o.archivedAt !== null }]),
    ),
    moduleLive,
    pairing,
  });
}

export async function getAssessment(db: Db, id: string): Promise<AdminAssessment> {
  const [row] = await db
    .select({ a: assessments, courseTitle: courses.title, moduleTitle: modules.title })
    .from(assessments)
    .innerJoin(courses, eq(courses.id, assessments.courseId))
    .leftJoin(modules, eq(modules.id, assessments.moduleId))
    .where(and(eq(assessments.id, id), isNull(assessments.archivedAt)));
  if (row === undefined) throw NOT_FOUND;
  const a = row.a;

  const versionRows = await db
    .select()
    .from(assessmentVersions)
    .where(eq(assessmentVersions.assessmentId, id));
  const working =
    versionRows.find((v) => v.status === 'DRAFT') ??
    versionRows.find((v) => v.status === 'PUBLISHED');
  if (working === undefined) throw new Error(`assessment ${id} has no working version`);

  const summaries = await versionSummaries(db, [id]);
  const workingSummary = summaries.find((v) => v.id === working.id);
  if (workingSummary === undefined) throw new Error('missing version summary');
  const items = await versionItems(db, working.id);
  const counterpart = await counterpartOf(db, a);

  return {
    id: a.id,
    courseId: a.courseId,
    courseTitle: row.courseTitle,
    moduleId: a.moduleId,
    moduleTitle: row.moduleTitle,
    stage: a.stage,
    title: a.title,
    counterpart:
      counterpart === null
        ? null
        : {
            id: counterpart.id,
            title: counterpart.title,
            publishedVersionNo: counterpart.published?.versionNo ?? null,
          },
    versions: summaries.map((v) => ({
      id: v.id,
      versionNo: v.versionNo,
      status: v.status,
      publishedAt: v.publishedAt,
      questionCount: v.questionCount,
      totalMarks: v.totalMarks,
    })),
    working: {
      ...workingSummary,
      passMarkPercent: working.passMarkPercent,
      pairingMode: working.pairingMode,
      policy: working.policy,
      items,
    },
    publishProblems:
      working.status === 'DRAFT' ? await draftProblems(db, a, working, items, counterpart) : [],
  };
}

export async function listCourseAssessments(db: Db, courseId: string): Promise<CourseAssessments> {
  const course = await requireCourse(db, courseId);
  const moduleRows = await db
    .select({ id: modules.id, title: modules.title })
    .from(modules)
    .where(and(eq(modules.courseId, courseId), isNull(modules.archivedAt)))
    .orderBy(asc(modules.position));
  // Assessments of removed modules are kept but no longer listed.
  const rows = await db
    .select({
      id: assessments.id,
      stage: assessments.stage,
      moduleId: assessments.moduleId,
      title: assessments.title,
    })
    .from(assessments)
    .leftJoin(modules, eq(modules.id, assessments.moduleId))
    .where(
      and(
        eq(assessments.courseId, courseId),
        isNull(assessments.archivedAt),
        or(isNull(assessments.moduleId), isNull(modules.archivedAt)),
      ),
    );
  const versions = await versionSummaries(
    db,
    rows.map((r) => r.id),
  );
  return {
    courseId: course.id,
    courseCode: course.code,
    courseTitle: course.title,
    modules: moduleRows,
    assessments: rows.map((r) => {
      const own = versions.filter((v) => v.assessmentId === r.id);
      const draft = own.find((v) => v.status === 'DRAFT');
      const published = own.find((v) => v.status === 'PUBLISHED');
      const working = draft ?? published;
      return {
        ...r,
        publishedVersionNo: published?.versionNo ?? null,
        draftVersionNo: draft?.versionNo ?? null,
        questionCount: working?.questionCount ?? 0,
        totalMarks: working?.totalMarks ?? 0,
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Changing assessments. Every change locks the assessment row first.
// ---------------------------------------------------------------------------

async function lockAssessment(db: Db, id: string): Promise<Assessment> {
  const [a] = await db
    .select()
    .from(assessments)
    .where(and(eq(assessments.id, id), isNull(assessments.archivedAt)))
    .for('update');
  if (a === undefined) throw NOT_FOUND;
  return a;
}

async function findVersion(db: Db, assessmentId: string, status: Version['status']) {
  const [v] = await db
    .select()
    .from(assessmentVersions)
    .where(
      and(eq(assessmentVersions.assessmentId, assessmentId), eq(assessmentVersions.status, status)),
    );
  return v ?? null;
}

async function requireDraft(db: Db, assessmentId: string) {
  const draft = await findVersion(db, assessmentId, 'DRAFT');
  if (draft === null) throw NO_DRAFT;
  return draft;
}

/** Copies every item, with its question id and objectives, from one version to another. */
async function copyItems(db: Db, fromVersionId: string, toVersionId: string) {
  await db.execute(sql`
    insert into assessment_items (assessment_version_id, question_id, position, type, content, marks)
    select ${toVersionId}, question_id, position, type, content, marks
    from assessment_items where assessment_version_id = ${fromVersionId}`);
  await db.execute(sql`
    insert into assessment_item_objectives (item_id, objective_id)
    select n.id, o.objective_id
    from assessment_items n
    join assessment_items p on p.assessment_version_id = ${fromVersionId} and p.question_id = n.question_id
    join assessment_item_objectives o on o.item_id = p.id
    where n.assessment_version_id = ${toVersionId}`);
}

type AuditDetail = Record<string, string | number | boolean | null>;

async function audit(db: Db, actor: Actor, a: Assessment, action: string, extra: AuditDetail = {}) {
  await recordAudit(db, actor, {
    action,
    entityType: 'assessment',
    entityId: a.id,
    metadata: { courseId: a.courseId, ...extra },
  });
}

export async function createAssessment(
  database: Database,
  actor: Actor,
  courseId: string,
  input: CreateAssessmentRequest,
) {
  try {
    return await database.transaction(async ({ db }) => {
      await requireCourse(db, courseId);
      if (input.moduleId !== null) {
        const [m] = await db
          .select({ id: modules.id })
          .from(modules)
          .where(
            and(
              eq(modules.id, input.moduleId),
              eq(modules.courseId, courseId),
              isNull(modules.archivedAt),
            ),
          )
          .for('share');
        if (m === undefined) throw NOT_FOUND;
      }
      const [a] = await db
        .insert(assessments)
        .values({
          courseId,
          moduleId: input.moduleId,
          stage: input.stage,
          title: input.title,
          createdBy: actor.actorUserId,
        })
        .returning();
      if (a === undefined) throw new Error('insert failed');
      await db.insert(assessmentVersions).values({
        assessmentId: a.id,
        versionNo: 1,
        pairingMode: isPostStage(a.stage) ? 'EQUIVALENT_OBJECTIVES' : null,
        policy: DEFAULT_POLICY,
      });
      await audit(db, actor, a, 'assessment.created', { stage: a.stage });
      return getAssessment(db, a.id);
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError(409, 'stage-taken', 'This stage already has an assessment.');
    }
    throw error;
  }
}

export async function renameAssessment(
  database: Database,
  actor: Actor,
  id: string,
  title: string,
) {
  return database.transaction(async ({ db }) => {
    const a = await lockAssessment(db, id);
    await db.update(assessments).set({ title }).where(eq(assessments.id, id));
    await audit(db, actor, a, 'assessment.renamed');
    return getAssessment(db, id);
  });
}

/** Removes an assessment that was never published. It is archived, never deleted. */
export async function archiveAssessment(database: Database, actor: Actor, id: string) {
  await database.transaction(async ({ db }) => {
    const a = await lockAssessment(db, id);
    const [published] = await db
      .select({ id: assessmentVersions.id })
      .from(assessmentVersions)
      .where(and(eq(assessmentVersions.assessmentId, id), ne(assessmentVersions.status, 'DRAFT')));
    if (published !== undefined) {
      throw new AppError(
        409,
        'assessment-published',
        'A published assessment can’t be removed, because learners may have taken it.',
      );
    }
    await db.update(assessments).set({ archivedAt: new Date() }).where(eq(assessments.id, id));
    await audit(db, actor, a, 'assessment.archived');
  });
}

export async function updateDraftSettings(
  database: Database,
  actor: Actor,
  id: string,
  input: DraftSettingsRequest,
) {
  return database.transaction(async ({ db }) => {
    const a = await lockAssessment(db, id);
    const draft = await requireDraft(db, id);
    const pairingMode: PairingMode | null = isPostStage(a.stage)
      ? (input.pairingMode ?? 'EQUIVALENT_OBJECTIVES')
      : null;
    await db
      .update(assessmentVersions)
      .set({
        passMarkPercent: input.passMarkPercent,
        pairingMode,
        policy: { ...draft.policy, timeLimitMinutes: input.timeLimitMinutes },
      })
      .where(eq(assessmentVersions.id, draft.id));
    await audit(db, actor, a, 'assessment.settings_updated', {
      versionNo: draft.versionNo,
      passMarkPercent: input.passMarkPercent,
      pairingMode,
      timeLimitMinutes: input.timeLimitMinutes,
    });
    return getAssessment(db, id);
  });
}

/** Starts a new draft as a copy of the current published version. */
export async function createVersion(database: Database, actor: Actor, id: string) {
  return database.transaction(async ({ db }) => {
    const a = await lockAssessment(db, id);
    if ((await findVersion(db, id, 'DRAFT')) !== null) {
      throw new AppError(409, 'draft-exists', 'A draft version already exists.');
    }
    const published = await findVersion(db, id, 'PUBLISHED');
    if (published === null) throw new Error(`assessment ${id} has no version`);
    const [{ last } = { last: 0 }] = await db
      .select({ last: max(assessmentVersions.versionNo) })
      .from(assessmentVersions)
      .where(eq(assessmentVersions.assessmentId, id));
    const [draft] = await db
      .insert(assessmentVersions)
      .values({
        assessmentId: id,
        versionNo: (last ?? 0) + 1,
        passMarkPercent: published.passMarkPercent,
        pairingMode: published.pairingMode,
        // Current rules, keeping the time limit the Admin chose (null on older versions).
        policy: { ...DEFAULT_POLICY, timeLimitMinutes: published.policy.timeLimitMinutes },
      })
      .returning();
    if (draft === undefined) throw new Error('insert failed');
    await copyItems(db, published.id, draft.id);
    await audit(db, actor, a, 'assessment.version_created', { versionNo: draft.versionNo });
    return getAssessment(db, id);
  });
}

/** Replaces the draft's questions with copies of the published pre-assessment's questions. */
export async function copyPreQuestions(database: Database, actor: Actor, id: string) {
  return database.transaction(async ({ db }) => {
    const a = await lockAssessment(db, id);
    const draft = await requireDraft(db, id);
    const pre = isPostStage(a.stage) ? await counterpartOf(db, a) : null;
    const source = pre?.published ?? null;
    if (source === null) {
      throw new AppError(409, 'no-published-pre', 'Publish the pre-assessment first.');
    }
    await db.delete(assessmentItems).where(eq(assessmentItems.assessmentVersionId, draft.id));
    await copyItems(db, source.id, draft.id);
    await audit(db, actor, a, 'assessment.questions_copied', {
      versionNo: draft.versionNo,
      fromVersionId: source.id,
    });
    return getAssessment(db, id);
  });
}

export async function publishAssessment(database: Database, actor: Actor, id: string) {
  return database.transaction(async ({ db }) => {
    const a = await lockAssessment(db, id);
    const draft = await requireDraft(db, id);
    const items = await versionItems(db, draft.id);
    const problems = await draftProblems(db, a, draft, items, await counterpartOf(db, a));
    if (problems.length > 0) {
      throw new AppError(
        422,
        'assessment-incomplete',
        'This assessment can’t be published yet.',
        problems,
      );
    }
    // Order matters: only one PUBLISHED version may exist at a time.
    await db
      .update(assessmentVersions)
      .set({ status: 'SUPERSEDED' })
      .where(
        and(eq(assessmentVersions.assessmentId, id), eq(assessmentVersions.status, 'PUBLISHED')),
      );
    await db
      .update(assessmentVersions)
      .set({ status: 'PUBLISHED', publishedAt: new Date(), publishedBy: actor.actorUserId })
      .where(eq(assessmentVersions.id, draft.id));
    await audit(db, actor, a, 'assessment.published', { versionNo: draft.versionNo });
    return getAssessment(db, id);
  });
}

// ---------------------------------------------------------------------------
// Draft questions
// ---------------------------------------------------------------------------

async function insertObjectiveLinks(db: Db, itemId: string, objectiveIds: readonly string[]) {
  await db
    .insert(assessmentItemObjectives)
    .values(objectiveIds.map((objectiveId) => ({ itemId, objectiveId })));
}

export async function addItem(database: Database, actor: Actor, id: string, input: ItemInput) {
  return database.transaction(async ({ db }) => {
    const a = await lockAssessment(db, id);
    const draft = await requireDraft(db, id);
    await requireLiveObjectives(db, a.courseId, input.objectiveIds);
    const [{ last } = { last: 0 }] = await db
      .select({ last: max(assessmentItems.position) })
      .from(assessmentItems)
      .where(eq(assessmentItems.assessmentVersionId, draft.id));
    const position = (last ?? 0) + 1;
    if (position > MAX_QUESTIONS) {
      throw new AppError(
        422,
        'too-many-questions',
        `An assessment can have at most ${MAX_QUESTIONS} questions.`,
      );
    }
    const [item] = await db
      .insert(assessmentItems)
      .values({
        assessmentVersionId: draft.id,
        position,
        type: input.question.type,
        content: input.question,
        marks: input.marks,
      })
      .returning({ id: assessmentItems.id });
    if (item === undefined) throw new Error('insert failed');
    await insertObjectiveLinks(db, item.id, input.objectiveIds);
    await audit(db, actor, a, 'assessment_item.created', {
      versionNo: draft.versionNo,
      itemId: item.id,
    });
    return getAssessment(db, id);
  });
}

/** Locks the item's assessment and returns the item, which must be in a draft. */
async function lockDraftItem(db: Db, itemId: string) {
  const [owner] = await db
    .select({ assessmentId: assessmentVersions.assessmentId })
    .from(assessmentItems)
    .innerJoin(assessmentVersions, eq(assessmentVersions.id, assessmentItems.assessmentVersionId))
    .where(eq(assessmentItems.id, itemId));
  if (owner === undefined) throw NOT_FOUND;
  const a = await lockAssessment(db, owner.assessmentId);
  const [row] = await db
    .select({ item: assessmentItems, version: assessmentVersions })
    .from(assessmentItems)
    .innerJoin(assessmentVersions, eq(assessmentVersions.id, assessmentItems.assessmentVersionId))
    .where(eq(assessmentItems.id, itemId));
  if (row === undefined) throw NOT_FOUND;
  if (row.version.status !== 'DRAFT') throw NO_DRAFT;
  return { a, item: row.item, version: row.version };
}

export async function updateItem(
  database: Database,
  actor: Actor,
  itemId: string,
  input: ItemInput,
) {
  return database.transaction(async ({ db }) => {
    const { a, version } = await lockDraftItem(db, itemId);
    await requireLiveObjectives(db, a.courseId, input.objectiveIds);
    await db
      .update(assessmentItems)
      .set({ type: input.question.type, content: input.question, marks: input.marks })
      .where(eq(assessmentItems.id, itemId));
    await db.delete(assessmentItemObjectives).where(eq(assessmentItemObjectives.itemId, itemId));
    await insertObjectiveLinks(db, itemId, input.objectiveIds);
    await audit(db, actor, a, 'assessment_item.updated', { versionNo: version.versionNo, itemId });
    return getAssessment(db, a.id);
  });
}

export async function moveItem(
  database: Database,
  actor: Actor,
  itemId: string,
  direction: 'up' | 'down',
) {
  return database.transaction(async ({ db }) => {
    const { a, item, version } = await lockDraftItem(db, itemId);
    const target = direction === 'up' ? item.position - 1 : item.position + 1;
    const [neighbour] = await db
      .select({ id: assessmentItems.id })
      .from(assessmentItems)
      .where(
        and(
          eq(assessmentItems.assessmentVersionId, version.id),
          eq(assessmentItems.position, target),
        ),
      );
    if (neighbour !== undefined) {
      // The position constraint is deferred, so the swap is checked at commit.
      await db
        .update(assessmentItems)
        .set({ position: target })
        .where(eq(assessmentItems.id, itemId));
      await db
        .update(assessmentItems)
        .set({ position: item.position })
        .where(eq(assessmentItems.id, neighbour.id));
      await audit(db, actor, a, 'assessment_item.moved', {
        versionNo: version.versionNo,
        itemId,
        direction,
      });
    }
    return getAssessment(db, a.id);
  });
}

/** Draft questions have no history, so they are deleted; published ones never are. */
export async function removeItem(database: Database, actor: Actor, itemId: string) {
  return database.transaction(async ({ db }) => {
    const { a, item, version } = await lockDraftItem(db, itemId);
    await db.delete(assessmentItems).where(eq(assessmentItems.id, itemId));
    await db.execute(sql`update assessment_items set position = position - 1
      where assessment_version_id = ${version.id} and position > ${item.position}`);
    await audit(db, actor, a, 'assessment_item.removed', { versionNo: version.versionNo, itemId });
    return getAssessment(db, a.id);
  });
}

// ---------------------------------------------------------------------------
// Benchmarks and KRAs (D-14)
// ---------------------------------------------------------------------------

const benchmarkModules = alias(modules, 'benchmark_module');

async function benchmarkRows(db: Db, where: ReturnType<typeof eq>): Promise<Benchmark[]> {
  const rows = await db
    .select({
      b: benchmarks,
      moduleTitle: benchmarkModules.title,
      objectiveStatement: learningObjectives.statement,
    })
    .from(benchmarks)
    .leftJoin(benchmarkModules, eq(benchmarkModules.id, benchmarks.moduleId))
    .leftJoin(learningObjectives, eq(learningObjectives.id, benchmarks.objectiveId))
    .where(where)
    .orderBy(asc(benchmarks.createdAt), asc(benchmarks.id));
  return rows.map(({ b, moduleTitle, objectiveStatement }) => ({
    id: b.id,
    name: b.name,
    isKra: b.isKra,
    metric: b.metric,
    moduleId: b.moduleId,
    moduleTitle,
    objectiveId: b.objectiveId,
    objectiveStatement,
    threshold: b.threshold,
    status: b.archivedAt === null ? 'ACTIVE' : 'ARCHIVED',
  }));
}

export async function listBenchmarks(db: Db, courseId: string) {
  await requireCourse(db, courseId);
  return { items: await benchmarkRows(db, eq(benchmarks.courseId, courseId)) };
}

async function checkBenchmarkTargets(db: Db, courseId: string, input: BenchmarkInput) {
  if (input.moduleId !== null) {
    const [m] = await db
      .select({ id: modules.id })
      .from(modules)
      .where(
        and(
          eq(modules.id, input.moduleId),
          eq(modules.courseId, courseId),
          isNull(modules.archivedAt),
        ),
      )
      .for('share');
    if (m === undefined) {
      throw new AppError(422, 'invalid-module', 'Choose a module of this course.', [
        { path: '/moduleId', message: 'Choose a module of this course.' },
      ]);
    }
  }
  if (input.objectiveId !== null) {
    try {
      await requireLiveObjectives(db, courseId, [input.objectiveId]);
    } catch {
      throw new AppError(422, 'invalid-objectives', 'Choose an active objective of this course.', [
        { path: '/objectiveId', message: 'Choose an active objective of this course.' },
      ]);
    }
  }
}

const benchmarkValues = (input: BenchmarkInput) => ({
  name: input.name,
  isKra: input.isKra,
  metric: input.metric,
  moduleId: input.moduleId,
  objectiveId: input.objectiveId,
  threshold: input.threshold,
});

async function benchmarkResult(db: Db, id: string) {
  const [b] = await benchmarkRows(db, eq(benchmarks.id, id));
  if (b === undefined) throw NOT_FOUND;
  return b;
}

export async function createBenchmark(
  database: Database,
  actor: Actor,
  courseId: string,
  input: BenchmarkInput,
) {
  return database.transaction(async ({ db }) => {
    await requireCourse(db, courseId);
    await checkBenchmarkTargets(db, courseId, input);
    const [b] = await db
      .insert(benchmarks)
      .values({ courseId, ...benchmarkValues(input) })
      .returning({ id: benchmarks.id });
    if (b === undefined) throw new Error('insert failed');
    await recordAudit(db, actor, {
      action: 'benchmark.created',
      entityType: 'benchmark',
      entityId: b.id,
      metadata: { courseId, metric: input.metric, isKra: input.isKra, threshold: input.threshold },
    });
    return benchmarkResult(db, b.id);
  });
}

export async function updateBenchmark(
  database: Database,
  actor: Actor,
  id: string,
  input: BenchmarkInput | { archived: boolean },
) {
  return database.transaction(async ({ db }) => {
    const rule = {
      name: benchmarks.name,
      isKra: benchmarks.isKra,
      metric: benchmarks.metric,
      moduleId: benchmarks.moduleId,
      objectiveId: benchmarks.objectiveId,
      threshold: benchmarks.threshold,
    };
    const [current] = await db
      .select({ courseId: benchmarks.courseId, before: rule })
      .from(benchmarks)
      .where(eq(benchmarks.id, id))
      .for('update');
    if (current === undefined) throw NOT_FOUND;
    // Results are computed from the current rule, so an edit keeps the old rule in the audit.
    let change = {};
    if ('archived' in input) {
      await db
        .update(benchmarks)
        .set({ archivedAt: input.archived ? sql`coalesce(${benchmarks.archivedAt}, now())` : null })
        .where(eq(benchmarks.id, id));
    } else {
      await checkBenchmarkTargets(db, current.courseId, input);
      const [updated] = await db
        .update(benchmarks)
        .set(benchmarkValues(input))
        .where(eq(benchmarks.id, id))
        .returning(rule);
      change = { before: current.before, after: updated };
    }
    await recordAudit(db, actor, {
      action:
        'archived' in input
          ? `benchmark.${input.archived ? 'archived' : 'reactivated'}`
          : 'benchmark.updated',
      entityType: 'benchmark',
      entityId: id,
      metadata: { courseId: current.courseId, ...change },
    });
    return benchmarkResult(db, id);
  });
}
