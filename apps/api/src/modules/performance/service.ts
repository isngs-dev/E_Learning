import type {
  AssessmentStage,
  BenchmarkFigure,
  BenchmarkMetric,
  Comparison,
  CoursePerformance,
  CourseStatus,
  EnrolmentStatus,
  LearnerPerformance,
  LearnerResults,
  ObjectiveFigure,
  Progress,
  ResultFigure,
} from '@elearning/contracts';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Db } from '../../db/client.ts';
import {
  assessmentItemObjectives,
  assessments,
  assessmentVersions,
  attemptResults,
  attempts,
  batches,
  benchmarks,
  courses,
  enrolments,
  fileObjects,
  learningObjectives,
  learningResources,
  modules,
  resourceCompletions,
  responseGrades,
  responses,
  topics,
  users,
} from '../../db/schema/index.ts';
import { AppError } from '../../lib/errors.ts';
import { assessmentRank } from '../attempts/rules.ts';
import {
  average,
  benchmarkMet,
  change,
  type MarkedItem,
  type Marks,
  objectiveMarks,
  percentOf,
  progressPercent,
  strength,
} from './rules.ts';

const NOT_FOUND = new AppError(404, 'not-found', 'This item does not exist.');

const isPre = (stage: AssessmentStage) => stage === 'COURSE_PRE' || stage === 'MODULE_PRE';

interface Latest {
  attemptId: string;
  attemptNo: number;
  marks: number;
  maxMarks: number;
  percentage: string;
  passed: boolean;
  releasedAt: Date | null;
}

interface EnrolmentFacts {
  id: string;
  status: EnrolmentStatus;
  learner: { id: string; name: string; email: string };
  batch: { id: string; name: string } | null;
}

/** Everything the figures are computed from, for one course and some of its enrolments. */
interface Facts {
  course: { id: string; title: string; status: CourseStatus };
  enrolments: EnrolmentFacts[];
  modules: { id: string; title: string }[];
  /** Required resources that count towards progress. */
  resources: { id: string; moduleId: string }[];
  /** Assessments with a published version, in course order. */
  assessments: { id: string; title: string; stage: AssessmentStage; moduleId: string | null }[];
  completions: Map<string, Set<string>>;
  submitted: Map<string, Set<string>>;
  /** Latest graded attempt per enrolment, then per assessment (D-02). */
  latest: Map<string, Map<string, Latest>>;
  /** Graded questions of those attempts, with their objectives. */
  marked: Map<string, MarkedItem[]>;
  objectives: { id: string; statement: string }[];
  benchmarks: {
    id: string;
    name: string;
    isKra: boolean;
    metric: BenchmarkMetric;
    moduleId: string | null;
    objectiveId: string | null;
    threshold: number;
  }[];
}

type Filter = { enrolmentIds: string[] } | { batchId: string | null };
/** `none`: progress only. `released`: only results the learner has been shown (D-04). */
type Scores = 'none' | 'all' | 'released';

/**
 * `column = any($1)` with the ids as one array parameter. Drizzle's inArray adds one
 * parameter per id, which costs about 2 ms of CPU per query at 200 ids.
 */
const anyOf = (column: AnyPgColumn, ids: string[]) =>
  sql`${column} = any(${sql.param(ids)}::uuid[])`;

const group = <T>(rows: T[], key: (row: T) => string) => {
  const map = new Map<string, T[]>();
  for (const row of rows) map.set(key(row), [...(map.get(key(row)) ?? []), row]);
  return map;
};

/**
 * Reads the facts of several courses in a fixed number of queries, whatever the number of
 * courses or learners. With `scores` 'none', only what progress needs is read. Courses that
 * do not exist are missing from the result.
 */
// ponytail: whole courses in memory; add paging or a snapshot table if load tests need it.
async function loadFactsMany(
  db: Db,
  courseIds: string[],
  filter: Filter,
  scores: Scores,
): Promise<Map<string, Facts>> {
  if (courseIds.length === 0) return new Map();
  const courseRows = await db
    .select({ id: courses.id, title: courses.title, status: courses.status })
    .from(courses)
    .where(anyOf(courses.id, courseIds));

  const enrolmentRows = await db
    .select({
      id: enrolments.id,
      courseId: enrolments.courseId,
      status: enrolments.status,
      learnerId: users.id,
      name: users.name,
      email: users.email,
      batchId: batches.id,
      batchName: batches.name,
    })
    .from(enrolments)
    .innerJoin(users, eq(users.id, enrolments.learnerId))
    .leftJoin(batches, eq(batches.id, enrolments.batchId))
    .where(
      and(
        anyOf(enrolments.courseId, courseIds),
        'enrolmentIds' in filter
          ? anyOf(enrolments.id, filter.enrolmentIds)
          : and(
              inArray(enrolments.status, ['ACTIVE', 'COMPLETED']),
              filter.batchId === null ? undefined : eq(enrolments.batchId, filter.batchId),
            ),
      ),
    )
    .orderBy(asc(users.name), asc(enrolments.id));
  const enrolmentIds = enrolmentRows.map((e) => e.id);

  const moduleRows = await db
    .select({
      id: modules.id,
      courseId: modules.courseId,
      title: modules.title,
      position: modules.position,
    })
    .from(modules)
    .where(and(anyOf(modules.courseId, courseIds), isNull(modules.archivedAt)))
    .orderBy(asc(modules.position));
  const resources = await db
    .select({ id: learningResources.id, moduleId: modules.id, courseId: modules.courseId })
    .from(learningResources)
    .innerJoin(fileObjects, eq(fileObjects.id, learningResources.fileObjectId))
    .innerJoin(topics, eq(topics.id, learningResources.topicId))
    .innerJoin(modules, eq(modules.id, topics.moduleId))
    .where(
      and(
        anyOf(modules.courseId, courseIds),
        isNull(modules.archivedAt),
        isNull(topics.archivedAt),
        isNull(learningResources.archivedAt),
        eq(learningResources.isRequired, true),
        eq(fileObjects.status, 'AVAILABLE'),
      ),
    );
  const published = await db
    .select({
      id: assessments.id,
      courseId: assessments.courseId,
      title: assessments.title,
      stage: assessments.stage,
      moduleId: assessments.moduleId,
      modulePosition: modules.position,
    })
    .from(assessments)
    .innerJoin(
      assessmentVersions,
      and(
        eq(assessmentVersions.assessmentId, assessments.id),
        eq(assessmentVersions.status, 'PUBLISHED'),
      ),
    )
    .leftJoin(modules, eq(modules.id, assessments.moduleId))
    .where(
      and(
        anyOf(assessments.courseId, courseIds),
        isNull(assessments.archivedAt),
        isNull(modules.archivedAt),
      ),
    );
  published.sort((a, b) => assessmentRank(a) - assessmentRank(b));
  const assessmentIds = published.map((a) => a.id);

  const none = enrolmentIds.length === 0;
  const completionRows = none
    ? []
    : await db
        .select({
          enrolmentId: resourceCompletions.enrolmentId,
          resourceId: resourceCompletions.resourceId,
        })
        .from(resourceCompletions)
        .where(anyOf(resourceCompletions.enrolmentId, enrolmentIds));
  const submittedRows =
    none || assessmentIds.length === 0
      ? []
      : await db
          .selectDistinct({
            enrolmentId: attempts.enrolmentId,
            assessmentId: attempts.assessmentId,
          })
          .from(attempts)
          .where(
            and(
              anyOf(attempts.enrolmentId, enrolmentIds),
              anyOf(attempts.assessmentId, assessmentIds),
              isNotNull(attempts.submittedAt),
            ),
          );

  const latestRows =
    scores === 'none' || none || assessmentIds.length === 0
      ? []
      : await db
          .selectDistinctOn([attempts.enrolmentId, attempts.assessmentId], {
            enrolmentId: attempts.enrolmentId,
            assessmentId: attempts.assessmentId,
            attemptId: attempts.id,
            attemptNo: attempts.attemptNo,
            marks: attemptResults.rawMarks,
            maxMarks: attemptResults.maxMarks,
            percentage: attemptResults.percentage,
            passed: attemptResults.passed,
            releasedAt: attemptResults.releasedAt,
          })
          .from(attempts)
          .innerJoin(attemptResults, eq(attemptResults.attemptId, attempts.id))
          .where(
            and(
              anyOf(attempts.enrolmentId, enrolmentIds),
              anyOf(attempts.assessmentId, assessmentIds),
              eq(attempts.status, 'GRADED'),
            ),
          )
          .orderBy(attempts.enrolmentId, attempts.assessmentId, desc(attempts.attemptNo))
          // A held latest result hides the assessment, never falls back to an older attempt.
          .then((rows) =>
            scores === 'released' ? rows.filter((r) => r.releasedAt !== null) : rows,
          );
  const markedRows =
    latestRows.length === 0
      ? []
      : await db
          .select({
            attemptId: responses.attemptId,
            responseId: responses.id,
            awarded: responseGrades.awardedMarks,
            max: responseGrades.maxMarks,
            objectiveId: assessmentItemObjectives.objectiveId,
          })
          .from(responses)
          .innerJoin(responseGrades, eq(responseGrades.responseId, responses.id))
          .innerJoin(
            assessmentItemObjectives,
            eq(assessmentItemObjectives.itemId, responses.assessmentItemId),
          )
          .where(
            anyOf(
              responses.attemptId,
              latestRows.map((r) => r.attemptId),
            ),
          );
  const objectives =
    scores !== 'none'
      ? await db
          .select({
            id: learningObjectives.id,
            courseId: learningObjectives.courseId,
            statement: learningObjectives.statement,
          })
          .from(learningObjectives)
          .where(
            and(
              anyOf(learningObjectives.courseId, courseIds),
              isNull(learningObjectives.archivedAt),
            ),
          )
          .orderBy(asc(learningObjectives.createdAt), asc(learningObjectives.id))
      : [];
  const rules =
    scores !== 'none'
      ? await db
          .select({
            id: benchmarks.id,
            courseId: benchmarks.courseId,
            name: benchmarks.name,
            isKra: benchmarks.isKra,
            metric: benchmarks.metric,
            moduleId: benchmarks.moduleId,
            objectiveId: benchmarks.objectiveId,
            threshold: benchmarks.threshold,
          })
          .from(benchmarks)
          .where(and(anyOf(benchmarks.courseId, courseIds), isNull(benchmarks.archivedAt)))
          .orderBy(asc(benchmarks.name), asc(benchmarks.id))
      : [];

  // Keyed by enrolment or attempt, which belong to one course, so every course shares them.
  const latest = new Map<string, Map<string, Latest>>();
  for (const { enrolmentId, assessmentId, ...row } of latestRows) {
    const mine = latest.get(enrolmentId) ?? new Map<string, Latest>();
    mine.set(assessmentId, row);
    latest.set(enrolmentId, mine);
  }
  const marked = new Map<string, MarkedItem[]>();
  for (const [attemptId, rows] of group(markedRows, (r) => r.attemptId)) {
    marked.set(
      attemptId,
      [...group(rows, (r) => r.responseId).values()].map((pairs) => ({
        awarded: pairs[0]?.awarded ?? 0,
        max: pairs[0]?.max ?? 0,
        objectiveIds: pairs.map((p) => p.objectiveId),
      })),
    );
  }
  const sets = (rows: { enrolmentId: string; id: string }[]) => {
    const map = new Map<string, Set<string>>();
    for (const r of rows) map.set(r.enrolmentId, (map.get(r.enrolmentId) ?? new Set()).add(r.id));
    return map;
  };
  const completions = sets(
    completionRows.map((r) => ({ enrolmentId: r.enrolmentId, id: r.resourceId })),
  );
  const submitted = sets(
    submittedRows.map((r) => ({ enrolmentId: r.enrolmentId, id: r.assessmentId })),
  );

  const of = <T extends { courseId: string }>(rows: T[]) => group(rows, (r) => r.courseId);
  const byCourse = {
    enrolments: of(enrolmentRows),
    modules: of(moduleRows),
    resources: of(resources),
    assessments: of(published),
    objectives: of(objectives),
    benchmarks: of(rules),
  };
  const result = new Map<string, Facts>();
  for (const course of courseRows) {
    const pick = <T>(rows: Map<string, T[]>) => rows.get(course.id) ?? [];
    result.set(course.id, {
      course,
      enrolments: pick(byCourse.enrolments).map((e) => ({
        id: e.id,
        status: e.status,
        learner: { id: e.learnerId, name: e.name, email: e.email },
        batch:
          e.batchId === null || e.batchName === null ? null : { id: e.batchId, name: e.batchName },
      })),
      modules: pick(byCourse.modules).map(({ id, title }) => ({ id, title })),
      resources: pick(byCourse.resources).map(({ id, moduleId }) => ({ id, moduleId })),
      assessments: pick(byCourse.assessments).map(({ id, title, stage, moduleId }) => ({
        id,
        title,
        stage,
        moduleId,
      })),
      completions,
      submitted,
      latest,
      marked,
      objectives: pick(byCourse.objectives).map(({ id, statement }) => ({ id, statement })),
      benchmarks: pick(byCourse.benchmarks).map(
        ({ id, name, isKra, metric, moduleId, objectiveId, threshold }) => ({
          id,
          name,
          isKra,
          metric,
          moduleId,
          objectiveId,
          threshold,
        }),
      ),
    });
  }
  return result;
}

async function loadFacts(db: Db, courseId: string, filter: Filter, scores: Scores) {
  const facts = (await loadFactsMany(db, [courseId], filter, scores)).get(courseId);
  if (facts === undefined) throw NOT_FOUND;
  return facts;
}

function progressOf(facts: Facts, enrolmentId: string, moduleId?: string): Progress {
  const completed = facts.completions.get(enrolmentId) ?? new Set<string>();
  const submitted = facts.submitted.get(enrolmentId) ?? new Set<string>();
  const resources = facts.resources.filter(
    (r) => moduleId === undefined || r.moduleId === moduleId,
  );
  const tests = facts.assessments.filter((a) => moduleId === undefined || a.moduleId === moduleId);
  const done =
    resources.filter((r) => completed.has(r.id)).length +
    tests.filter((a) => submitted.has(a.id)).length;
  const total = resources.length + tests.length;
  return { done, total, percent: progressPercent(done, total) };
}

/** The module or objective a benchmark is about; null for the course as a whole. */
const scopeOf = (facts: Facts, b: Facts['benchmarks'][number]) =>
  facts.modules.find((m) => m.id === b.moduleId)?.title ??
  facts.objectives.find((o) => o.id === b.objectiveId)?.statement ??
  null;

function figuresFor(facts: Facts, e: EnrolmentFacts): LearnerPerformance {
  const mine = facts.latest.get(e.id) ?? new Map<string, Latest>();
  const resultOf = (stage: AssessmentStage, moduleId: string | null) => {
    const a = facts.assessments.find((x) => x.stage === stage && x.moduleId === moduleId);
    return a === undefined ? undefined : mine.get(a.id);
  };

  const results: ResultFigure[] = facts.assessments.flatMap((a) => {
    const r = mine.get(a.id);
    return r === undefined
      ? []
      : [
          {
            assessmentId: a.id,
            attemptId: r.attemptId,
            title: a.title,
            stage: a.stage,
            moduleId: a.moduleId,
            attemptNo: r.attemptNo,
            marks: r.marks,
            maxMarks: r.maxMarks,
            percentage: r.percentage,
            passed: r.passed,
          },
        ];
  });

  const compare = (moduleId: string | null, title: string): Comparison => {
    const pre = resultOf(moduleId === null ? 'COURSE_PRE' : 'MODULE_PRE', moduleId)?.percentage;
    const post = resultOf(moduleId === null ? 'COURSE_POST' : 'MODULE_POST', moduleId)?.percentage;
    return {
      moduleId,
      title,
      pre: pre ?? null,
      post: post ?? null,
      change: change(pre ?? null, post ?? null),
    };
  };
  const comparisons = [
    compare(null, facts.course.title),
    ...facts.modules
      .filter((m) => facts.assessments.some((a) => a.moduleId === m.id))
      .map((m) => compare(m.id, m.title)),
  ];

  const itemsOf = (pre: boolean) =>
    facts.assessments
      .filter((a) => isPre(a.stage) === pre)
      .flatMap((a) => {
        const r = mine.get(a.id);
        return r === undefined ? [] : (facts.marked.get(r.attemptId) ?? []);
      });
  const preMarks = objectiveMarks(itemsOf(true));
  const postMarks = objectiveMarks(itemsOf(false));
  const score = (m: Marks | undefined) =>
    m === undefined ? null : { ...m, percentage: percentOf(m) };
  const objectives: ObjectiveFigure[] = facts.objectives.map((o) => {
    const post = postMarks.get(o.id);
    return {
      objectiveId: o.id,
      statement: o.statement,
      pre: score(preMarks.get(o.id)),
      post: score(post),
      strength: post === undefined ? null : strength(post),
    };
  });

  const benchmarkFigures: BenchmarkFigure[] = facts.benchmarks.map((b) => {
    const rule = {
      benchmarkId: b.id,
      name: b.name,
      isKra: b.isKra,
      metric: b.metric,
      scope: scopeOf(facts, b),
      threshold: b.threshold,
    };
    const unmeasured = { ...rule, value: null, met: null };
    if (b.metric === 'IMPROVEMENT') {
      const delta = compare(b.moduleId, '').change;
      return delta === null
        ? unmeasured
        : {
            ...rule,
            value: delta,
            met: benchmarkMet({ metric: b.metric, change: delta }, b.threshold),
          };
    }
    const marks =
      b.metric === 'POST_SCORE'
        ? resultOf(b.moduleId === null ? 'COURSE_POST' : 'MODULE_POST', b.moduleId)
        : postMarks.get(b.objectiveId ?? '');
    return marks === undefined
      ? unmeasured
      : {
          ...rule,
          value: percentOf(marks),
          met: benchmarkMet({ metric: b.metric, marks }, b.threshold),
        };
  });

  return {
    enrolmentId: e.id,
    course: { id: facts.course.id, title: facts.course.title },
    learner: e.learner,
    batch: e.batch,
    enrolmentStatus: e.status,
    progress: progressOf(facts, e.id),
    modules: facts.modules.map((m) => ({
      id: m.id,
      title: m.title,
      progress: progressOf(facts, e.id, m.id),
    })),
    results,
    comparisons,
    objectives,
    benchmarks: benchmarkFigures,
  };
}

/** One learner's figures for one course (Admin). */
export async function enrolmentPerformance(
  db: Db,
  enrolmentId: string,
): Promise<LearnerPerformance> {
  const [row] = await db
    .select({ courseId: enrolments.courseId })
    .from(enrolments)
    .where(eq(enrolments.id, enrolmentId));
  if (row === undefined) throw NOT_FOUND;
  const facts = await loadFacts(db, row.courseId, { enrolmentIds: [enrolmentId] }, 'all');
  const [e] = facts.enrolments;
  if (e === undefined) throw NOT_FOUND;
  return figuresFor(facts, e);
}

/** Every current enrolment of a course, optionally one batch, with course figures (Admin). */
export async function coursePerformance(
  db: Db,
  courseId: string,
  batchId: string | null,
): Promise<CoursePerformance> {
  return performanceOf(await loadFacts(db, courseId, { batchId }, 'all'), batchId);
}

/** Course analytics for several courses at once (all batches), in the order given. */
export async function coursesPerformance(db: Db, courseIds: string[]) {
  const facts = await loadFactsMany(db, courseIds, { batchId: null }, 'all');
  return courseIds.flatMap((id) => {
    const f = facts.get(id);
    return f === undefined ? [] : [performanceOf(f, null)];
  });
}

function performanceOf(facts: Facts, batchId: string | null): CoursePerformance {
  const learners = facts.enrolments.map((e) => figuresFor(facts, e));
  const rows = learners.map((l) => {
    const course = l.comparisons[0];
    const post = facts.assessments.find((a) => a.stage === 'COURSE_POST');
    const postResult = l.results.find((r) => r.assessmentId === post?.id);
    return {
      enrolmentId: l.enrolmentId,
      learner: l.learner,
      batch: l.batch,
      enrolmentStatus: l.enrolmentStatus,
      progress: l.progress.percent,
      pre: course?.pre ?? null,
      post: course?.post ?? null,
      change: course?.change ?? null,
      postPassed: postResult?.passed ?? null,
      benchmarksMet: l.benchmarks.filter((b) => b.met === true).length,
      benchmarksMeasured: l.benchmarks.filter((b) => b.met !== null).length,
    };
  });
  const present = (values: (string | null)[]) => values.filter((v) => v !== null);

  return {
    course: facts.course,
    batchId,
    summary: {
      learners: rows.length,
      averageProgress: average(
        present(rows.map((r) => (r.progress === null ? null : `${String(r.progress)}.00`))),
      ),
      averagePre: average(present(rows.map((r) => r.pre))),
      averagePost: average(present(rows.map((r) => r.post))),
      averageChange: average(present(rows.map((r) => r.change)), true),
      postResults: rows.filter((r) => r.postPassed !== null).length,
      postPassed: rows.filter((r) => r.postPassed === true).length,
    },
    benchmarks: facts.benchmarks.map((b, i) => {
      const figures = learners.map((l) => l.benchmarks[i]);
      return {
        benchmarkId: b.id,
        name: b.name,
        isKra: b.isKra,
        metric: b.metric,
        scope: scopeOf(facts, b),
        threshold: b.threshold,
        measured: figures.filter((f) => f !== undefined && f.met !== null).length,
        met: figures.filter((f) => f?.met === true).length,
      };
    }),
    rows,
  };
}

/** Progress and completed resources for the learner's own course page. */
export async function learnerProgress(db: Db, courseId: string, enrolmentId: string) {
  return ownProgress(
    await loadFacts(db, courseId, { enrolmentIds: [enrolmentId] }, 'none'),
    enrolmentId,
  );
}

/** `learnerProgress` for several of the learner's enrolments at once, by course. */
export async function learnerProgressMany(
  db: Db,
  enrolled: { courseId: string; enrolmentId: string }[],
) {
  const facts = await loadFactsMany(
    db,
    enrolled.map((e) => e.courseId),
    { enrolmentIds: enrolled.map((e) => e.enrolmentId) },
    'none',
  );
  return new Map(
    enrolled.flatMap(({ courseId, enrolmentId }) => {
      const f = facts.get(courseId);
      return f === undefined ? [] : [[courseId, ownProgress(f, enrolmentId)] as const];
    }),
  );
}

function ownProgress(facts: Facts, enrolmentId: string) {
  return {
    course: progressOf(facts, enrolmentId),
    module: (moduleId: string) => progressOf(facts, enrolmentId, moduleId),
    completed: facts.completions.get(enrolmentId) ?? new Set<string>(),
  };
}

/**
 * The learner's own pre/post and objective figures, from released results only (D-04).
 * No benchmarks, names or other learners.
 */
export async function learnerResults(
  db: Db,
  courseId: string,
  enrolmentId: string,
): Promise<LearnerResults> {
  const facts = await loadFacts(db, courseId, { enrolmentIds: [enrolmentId] }, 'released');
  const [e] = facts.enrolments;
  if (e === undefined) throw NOT_FOUND;
  const { comparisons, objectives } = figuresFor(facts, e);
  return { comparisons, objectives };
}

/** What certificate eligibility (D-07) is decided from, for one enrolment. */
export async function certificateFacts(db: Db, enrolmentId: string) {
  const [row] = await db
    .select({ courseId: enrolments.courseId })
    .from(enrolments)
    .where(eq(enrolments.id, enrolmentId));
  if (row === undefined) throw NOT_FOUND;
  const facts = await loadFacts(db, row.courseId, { enrolmentIds: [enrolmentId] }, 'all');
  const [e] = facts.enrolments;
  if (e === undefined) throw NOT_FOUND;
  const completed = facts.completions.get(enrolmentId) ?? new Set<string>();
  const post = facts.assessments.find((a) => a.stage === 'COURSE_POST');
  const result = post === undefined ? undefined : facts.latest.get(enrolmentId)?.get(post.id);
  return {
    enrolmentStatus: e.status,
    learnerName: e.learner.name,
    courseTitle: facts.course.title,
    requiredResources: facts.resources.length,
    completedResources: facts.resources.filter((r) => completed.has(r.id)).length,
    hasPostAssessment: post !== undefined,
    post:
      result === undefined ? null : { passed: result.passed, released: result.releasedAt !== null },
  };
}
