import { z } from 'zod';

const timestamp = z.iso.datetime({ offset: true });
const text = (min: string, max: number) =>
  z.string().trim().min(1, min).max(max, `Use at most ${max} characters`);

// ---------------------------------------------------------------------------
// Learning objectives
// ---------------------------------------------------------------------------

export const ObjectiveInputSchema = z.object({
  statement: text('Enter the objective', 500),
});

export const ObjectiveSchema = z.object({
  id: z.uuid(),
  statement: z.string(),
  status: z.enum(['ACTIVE', 'ARCHIVED']),
});

export const ObjectiveListResponseSchema = z.object({ items: z.array(ObjectiveSchema) });

// ---------------------------------------------------------------------------
// Question formats (D-06). One registry drives validation, editors and renderers:
// adding a format means adding its schema here, an editor and a renderer.
// ---------------------------------------------------------------------------

export const QUESTION_TYPES = {
  SINGLE_CHOICE: { label: 'Single choice', grading: 'AUTO' },
  MULTIPLE_SELECT: { label: 'Multiple select', grading: 'AUTO' },
  TRUE_FALSE: { label: 'True or false', grading: 'AUTO' },
  DESCRIPTIVE: { label: 'Descriptive', grading: 'MANUAL' },
} as const;

export const QuestionTypeSchema = z.enum([
  'SINGLE_CHOICE',
  'MULTIPLE_SELECT',
  'TRUE_FALSE',
  'DESCRIPTIVE',
]);

export const MAX_OPTIONS = 10;

const stem = text('Enter the question', 5000);

export const ChoiceOptionSchema = z.object({
  id: z.uuid(),
  text: text('Enter the option text', 1000),
  isCorrect: z.boolean(),
});

const options = z
  .array(ChoiceOptionSchema)
  .min(2, 'Add at least two options')
  .max(MAX_OPTIONS, `Use at most ${MAX_OPTIONS} options`)
  .superRefine((list, ctx) => {
    if (new Set(list.map((o) => o.id)).size !== list.length) {
      ctx.addIssue({ code: 'custom', message: 'Option ids must be unique' });
    }
    const seen = new Set<string>();
    list.forEach((o, i) => {
      const key = o.text.trim().toLowerCase();
      if (seen.has(key)) {
        ctx.addIssue({ code: 'custom', path: [i, 'text'], message: 'Options must differ' });
      }
      seen.add(key);
    });
  });

const correctCount = (list: { isCorrect: boolean }[]) => list.filter((o) => o.isCorrect).length;

export const QuestionContentSchema = z.discriminatedUnion('type', [
  z
    .object({ type: z.literal('SINGLE_CHOICE'), stem, options })
    .refine((q) => correctCount(q.options) === 1, {
      path: ['options'],
      error: 'Mark exactly one option as correct',
    }),
  z
    .object({ type: z.literal('MULTIPLE_SELECT'), stem, options })
    .refine((q) => correctCount(q.options) >= 1, {
      path: ['options'],
      error: 'Mark at least one option as correct',
    }),
  z.object({ type: z.literal('TRUE_FALSE'), stem, answer: z.boolean() }),
  z.object({
    type: z.literal('DESCRIPTIVE'),
    stem,
    rubric: z.string().trim().max(5000, 'Use at most 5000 characters').default(''),
  }),
]);

export const MAX_QUESTIONS = 200;

export const AssessmentItemInputSchema = z.object({
  question: QuestionContentSchema,
  marks: z
    .number()
    .int('Use whole marks')
    .min(1, 'Use at least 1 mark')
    .max(100, 'Use at most 100 marks'),
  objectiveIds: z
    .array(z.uuid())
    .min(1, 'Choose at least one learning objective')
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length, 'Choose each objective once'),
});

export const AssessmentItemSchema = z.object({
  id: z.uuid(),
  /** Stable across versions and between paired pre/post assessments. */
  questionId: z.uuid(),
  position: z.number().int(),
  marks: z.number().int(),
  objectiveIds: z.array(z.uuid()),
  question: QuestionContentSchema,
});

// ---------------------------------------------------------------------------
// Assessments and versions
// ---------------------------------------------------------------------------

export const AssessmentStageSchema = z.enum([
  'COURSE_PRE',
  'MODULE_PRE',
  'MODULE_POST',
  'COURSE_POST',
]);
export const VersionStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'SUPERSEDED']);
export const PairingModeSchema = z.enum(['SAME_QUESTIONS', 'EQUIVALENT_OBJECTIVES']);

export const isModuleStage = (stage: AssessmentStage) =>
  stage === 'MODULE_PRE' || stage === 'MODULE_POST';
export const isPostStage = (stage: AssessmentStage) =>
  stage === 'MODULE_POST' || stage === 'COURSE_POST';

/**
 * Policy recorded on every version and never rewritten (D-41). D-02, D-03 and D-04 were
 * decided in Sprint 5; versions published before then keep `HELD_UNTIL_RELEASED`.
 */
/** Longest time limit an Admin can set: 8 hours. */
export const MAX_TIME_LIMIT_MINUTES = 480;

export const AssessmentPolicySchema = z.object({
  attemptsAllowed: z.literal(1),
  adminMayGrantAttempt: z.literal(true),
  scoreOfRecord: z.literal('LATEST_GRADED'),
  /** Whole minutes from the start of an attempt; null on versions published before limits. */
  timeLimitMinutes: z.number().int().min(1).max(MAX_TIME_LIMIT_MINUTES).nullable(),
  /** Held: an Admin releases each result. After grading: shown once fully graded (D-04). */
  resultRelease: z.enum(['HELD_UNTIL_RELEASED', 'AFTER_GRADING']),
  showCorrectAnswers: z.literal(false),
  negativeMarking: z.literal(false),
  partialCredit: z.literal(false),
  scoringRule: z.literal('v1'),
});

export const DEFAULT_POLICY: AssessmentPolicy = {
  attemptsAllowed: 1,
  adminMayGrantAttempt: true,
  scoreOfRecord: 'LATEST_GRADED',
  timeLimitMinutes: null,
  resultRelease: 'AFTER_GRADING',
  showCorrectAnswers: false,
  negativeMarking: false,
  partialCredit: false,
  scoringRule: 'v1',
};

export const CreateAssessmentRequestSchema = z
  .object({
    stage: AssessmentStageSchema,
    moduleId: z.uuid().nullable().default(null),
    title: text('Enter a title', 200),
  })
  .refine((a) => isModuleStage(a.stage) === (a.moduleId !== null), {
    path: ['moduleId'],
    error: 'Module stages need a module; course stages must not have one',
  });

export const RenameAssessmentRequestSchema = z.object({ title: text('Enter a title', 200) });

export const DraftSettingsRequestSchema = z.object({
  passMarkPercent: z
    .number()
    .int('Use a whole number')
    .min(1, 'Use at least 1%')
    .max(100, 'Use at most 100%')
    .nullable(),
  /** Only for post-assessments; ignored otherwise. */
  pairingMode: PairingModeSchema.nullable(),
  /** Required before publishing (D-03 revised). */
  timeLimitMinutes: z
    .number()
    .int('Use whole minutes')
    .min(1, 'Use at least 1 minute')
    .max(MAX_TIME_LIMIT_MINUTES, 'Use at most 480 minutes (8 hours)')
    .nullable(),
});

export const VersionSummarySchema = z.object({
  id: z.uuid(),
  versionNo: z.number().int(),
  status: VersionStatusSchema,
  publishedAt: timestamp.nullable(),
  questionCount: z.number().int(),
  totalMarks: z.number().int(),
});

export const ProblemItemSchema = z.object({ path: z.string(), message: z.string() });

export const AdminAssessmentSchema = z.object({
  id: z.uuid(),
  courseId: z.uuid(),
  courseTitle: z.string(),
  moduleId: z.uuid().nullable(),
  moduleTitle: z.string().nullable(),
  stage: AssessmentStageSchema,
  title: z.string(),
  /** The matching pre-assessment for a post stage, or post-assessment for a pre stage. */
  counterpart: z
    .object({ id: z.uuid(), title: z.string(), publishedVersionNo: z.number().int().nullable() })
    .nullable(),
  versions: z.array(VersionSummarySchema),
  /** The draft if there is one, otherwise the current published version. */
  working: VersionSummarySchema.extend({
    passMarkPercent: z.number().int().nullable(),
    pairingMode: PairingModeSchema.nullable(),
    policy: AssessmentPolicySchema,
    items: z.array(AssessmentItemSchema),
  }),
  /** What blocks publishing the draft; empty when it can be published or there is no draft. */
  publishProblems: z.array(ProblemItemSchema),
});

export const AssessmentSummarySchema = z.object({
  id: z.uuid(),
  stage: AssessmentStageSchema,
  moduleId: z.uuid().nullable(),
  title: z.string(),
  publishedVersionNo: z.number().int().nullable(),
  draftVersionNo: z.number().int().nullable(),
  questionCount: z.number().int(),
  totalMarks: z.number().int(),
});

export const CourseAssessmentsSchema = z.object({
  courseId: z.uuid(),
  courseCode: z.string(),
  courseTitle: z.string(),
  modules: z.array(z.object({ id: z.uuid(), title: z.string() })),
  assessments: z.array(AssessmentSummarySchema),
});

// ---------------------------------------------------------------------------
// Benchmarks and KRAs (D-14): `metric ≥ threshold`, evaluated in Sprint 6.
// ---------------------------------------------------------------------------

export const BenchmarkMetricSchema = z.enum(['POST_SCORE', 'IMPROVEMENT', 'OBJECTIVE_SCORE']);

export const BenchmarkInputSchema = z
  .object({
    name: text('Enter a name', 120),
    isKra: z.boolean(),
    metric: BenchmarkMetricSchema,
    /** Module level for POST_SCORE and IMPROVEMENT; null means the whole course. */
    moduleId: z.uuid().nullable().default(null),
    objectiveId: z.uuid().nullable().default(null),
    threshold: z
      .number()
      .int('Use a whole number')
      .min(0, 'Use 0 or more')
      .max(100, 'Use at most 100'),
  })
  .superRefine((b, ctx) => {
    if (b.metric === 'OBJECTIVE_SCORE') {
      if (b.objectiveId === null) {
        ctx.addIssue({ code: 'custom', path: ['objectiveId'], message: 'Choose an objective' });
      }
      if (b.moduleId !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['moduleId'],
          message: 'Objective rules apply to the whole course',
        });
      }
    } else if (b.objectiveId !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['objectiveId'],
        message: 'Only objective score rules use an objective',
      });
    }
  });

export const BenchmarkSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  isKra: z.boolean(),
  metric: BenchmarkMetricSchema,
  moduleId: z.uuid().nullable(),
  moduleTitle: z.string().nullable(),
  objectiveId: z.uuid().nullable(),
  objectiveStatement: z.string().nullable(),
  threshold: z.number().int(),
  status: z.enum(['ACTIVE', 'ARCHIVED']),
});

export const BenchmarkListResponseSchema = z.object({ items: z.array(BenchmarkSchema) });

export type Objective = z.infer<typeof ObjectiveSchema>;
export type QuestionType = z.infer<typeof QuestionTypeSchema>;
export type QuestionContent = z.infer<typeof QuestionContentSchema>;
export type QuestionContentInput = z.input<typeof QuestionContentSchema>;
export type ChoiceOption = z.infer<typeof ChoiceOptionSchema>;
export type AssessmentItemInput = z.input<typeof AssessmentItemInputSchema>;
export type AssessmentItem = z.infer<typeof AssessmentItemSchema>;
export type AssessmentStage = z.infer<typeof AssessmentStageSchema>;
export type VersionStatus = z.infer<typeof VersionStatusSchema>;
export type PairingMode = z.infer<typeof PairingModeSchema>;
export type AssessmentPolicy = z.infer<typeof AssessmentPolicySchema>;
export type CreateAssessmentRequest = z.input<typeof CreateAssessmentRequestSchema>;
export type DraftSettingsRequest = z.infer<typeof DraftSettingsRequestSchema>;
export type AdminAssessment = z.infer<typeof AdminAssessmentSchema>;
export type AssessmentSummary = z.infer<typeof AssessmentSummarySchema>;
export type CourseAssessments = z.infer<typeof CourseAssessmentsSchema>;
export type BenchmarkMetric = z.infer<typeof BenchmarkMetricSchema>;
export type BenchmarkInput = z.input<typeof BenchmarkInputSchema>;
export type Benchmark = z.infer<typeof BenchmarkSchema>;
export type BenchmarkListResponse = z.infer<typeof BenchmarkListResponseSchema>;
export type ObjectiveListResponse = z.infer<typeof ObjectiveListResponseSchema>;
