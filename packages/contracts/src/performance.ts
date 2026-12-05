import { z } from 'zod';
import { AssessmentStageSchema, BenchmarkMetricSchema } from './assessments.ts';
import { CourseStatusSchema, ProgressSchema } from './courses.ts';
import { EnrolmentStatusSchema } from './enrolments.ts';

// Figures follow docs/SCORING.md. Percentages and changes are 2-decimal strings.

const person = z.object({ id: z.uuid(), name: z.string(), email: z.string() });
const batch = z.object({ id: z.uuid(), name: z.string() }).nullable();
const score = z.object({
  marks: z.number().int(),
  maxMarks: z.number().int(),
  percentage: z.string(),
});

export const ResultFigureSchema = z.object({
  assessmentId: z.uuid(),
  /** The latest graded attempt, which this result comes from. */
  attemptId: z.uuid(),
  title: z.string(),
  stage: AssessmentStageSchema,
  moduleId: z.uuid().nullable(),
  attemptNo: z.number().int(),
  marks: z.number().int(),
  maxMarks: z.number().int(),
  percentage: z.string(),
  passed: z.boolean(),
});

/** Pre/post for the course (`moduleId` null) or one module. `change` is signed points. */
export const ComparisonSchema = z.object({
  moduleId: z.uuid().nullable(),
  title: z.string(),
  pre: z.string().nullable(),
  post: z.string().nullable(),
  change: z.string().nullable(),
});

export const StrengthSchema = z.enum(['STRONG', 'WEAK']);

export const ObjectiveFigureSchema = z.object({
  objectiveId: z.uuid(),
  statement: z.string(),
  pre: score.nullable(),
  post: score.nullable(),
  /** From the post score; null when neither strong nor weak, or not measured yet. */
  strength: StrengthSchema.nullable(),
});

const benchmarkRule = {
  benchmarkId: z.uuid(),
  name: z.string(),
  isKra: z.boolean(),
  metric: BenchmarkMetricSchema,
  /** Module or objective the rule is about; null for the course as a whole. */
  scope: z.string().nullable(),
  threshold: z.number().int(),
};

export const BenchmarkFigureSchema = z.object({
  ...benchmarkRule,
  /** Percentage, or signed change for improvement; null when not measured yet. */
  value: z.string().nullable(),
  met: z.boolean().nullable(),
});

export const LearnerPerformanceSchema = z.object({
  enrolmentId: z.uuid(),
  course: z.object({ id: z.uuid(), title: z.string() }),
  learner: person,
  batch,
  enrolmentStatus: EnrolmentStatusSchema,
  progress: ProgressSchema,
  modules: z.array(z.object({ id: z.uuid(), title: z.string(), progress: ProgressSchema })),
  results: z.array(ResultFigureSchema),
  comparisons: z.array(ComparisonSchema),
  objectives: z.array(ObjectiveFigureSchema),
  benchmarks: z.array(BenchmarkFigureSchema),
});

/** The learner's own figures, from results already shown to them (D-04). */
export const LearnerResultsSchema = z.object({
  comparisons: z.array(ComparisonSchema),
  objectives: z.array(ObjectiveFigureSchema),
});

export const CoursePerformanceQuerySchema = z.object({ batchId: z.uuid().optional() });

export const CoursePerformanceRowSchema = z.object({
  enrolmentId: z.uuid(),
  learner: person,
  batch,
  enrolmentStatus: EnrolmentStatusSchema,
  progress: z.number().int().nullable(),
  pre: z.string().nullable(),
  post: z.string().nullable(),
  change: z.string().nullable(),
  postPassed: z.boolean().nullable(),
  benchmarksMet: z.number().int(),
  benchmarksMeasured: z.number().int(),
});

export const CoursePerformanceSchema = z.object({
  course: z.object({ id: z.uuid(), title: z.string(), status: CourseStatusSchema }),
  batchId: z.uuid().nullable(),
  summary: z.object({
    learners: z.number().int(),
    averageProgress: z.string().nullable(),
    averagePre: z.string().nullable(),
    averagePost: z.string().nullable(),
    averageChange: z.string().nullable(),
    postResults: z.number().int(),
    postPassed: z.number().int(),
  }),
  benchmarks: z.array(
    z.object({ ...benchmarkRule, measured: z.number().int(), met: z.number().int() }),
  ),
  rows: z.array(CoursePerformanceRowSchema),
});

export type ResultFigure = z.infer<typeof ResultFigureSchema>;
export type Comparison = z.infer<typeof ComparisonSchema>;
export type Strength = z.infer<typeof StrengthSchema>;
export type ObjectiveFigure = z.infer<typeof ObjectiveFigureSchema>;
export type BenchmarkFigure = z.infer<typeof BenchmarkFigureSchema>;
export type LearnerPerformance = z.infer<typeof LearnerPerformanceSchema>;
export type LearnerResults = z.infer<typeof LearnerResultsSchema>;
export type CoursePerformanceQuery = z.input<typeof CoursePerformanceQuerySchema>;
export type CoursePerformanceRow = z.infer<typeof CoursePerformanceRowSchema>;
export type CoursePerformance = z.infer<typeof CoursePerformanceSchema>;
