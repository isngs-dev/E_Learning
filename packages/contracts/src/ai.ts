import { z } from 'zod';

const timestamp = z.iso.datetime({ offset: true });
const point = z.string().min(1).max(400);
const points = z.array(point).max(5);

/**
 * What the AI may return, and all a learner ever sees of it. Advisory text only: no marks,
 * no pass/fail and no benchmark status (R-AI-02). Used as the model's structured output.
 */
export const AiInsightSchema = z.object({
  summary: z.string().min(1).max(800),
  strengths: points,
  weaknesses: points,
  recommendations: points,
  /** Courses to take next, by code, chosen only from the catalogue the model was given. */
  nextCourses: z.array(z.object({ code: z.string().min(1).max(40), reason: point })).max(3),
});

export const AiAnalysisStatusSchema = z.enum([
  'PENDING',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'FAILED',
]);

export const AiFailureSchema = z.enum([
  'UNAVAILABLE',
  'REFUSED',
  'INVALID_OUTPUT',
  'BUDGET',
  'NOTHING_TO_ANALYSE',
]);

export const AiAnalysisSchema = z.object({
  id: z.uuid(),
  status: AiAnalysisStatusSchema,
  requestedAt: timestamp,
  requestedBy: z.string().nullable(),
  completedAt: timestamp.nullable(),
  reviewedAt: timestamp.nullable(),
  reviewedBy: z.string().nullable(),
  failure: AiFailureSchema.nullable(),
  model: z.string().nullable(),
  /** Estimated cost in US dollars, e.g. "0.0012". */
  costUsd: z.string(),
  /** Generated when the learner finished a module or the course, shown without review (D-05 revised). */
  automatic: z.boolean(),
  /** Automatic analyses written when the learner finished a module: that module's title. */
  module: z.string().nullable(),
  insight: AiInsightSchema.nullable(),
});

export const AiAnalysesResponseSchema = z.object({
  /** False when AI is switched off for this environment. */
  enabled: z.boolean(),
  /** This calendar month (UTC), in US dollars. */
  budget: z.object({ limitUsd: z.string(), spentUsd: z.string() }),
  /** Newest first, at most 20. */
  items: z.array(AiAnalysisSchema),
});

/** A course the AI suggests next: published, and one the learner is not enrolled in. */
export const NextCourseSchema = z.object({
  courseId: z.uuid(),
  code: z.string(),
  title: z.string(),
  summary: z.string(),
  reason: z.string(),
});

/** An approved (or automatic) analysis as the learner sees it. */
export const LearnerInsightSchema = AiInsightSchema.extend({
  approvedAt: timestamp,
  automatic: z.boolean(),
  /** Set when it was written after the learner finished this module (course still going on). */
  module: z.string().nullable(),
  nextCourses: z.array(NextCourseSchema),
});

export type AiInsight = z.infer<typeof AiInsightSchema>;
export type AiAnalysisStatus = z.infer<typeof AiAnalysisStatusSchema>;
export type AiFailure = z.infer<typeof AiFailureSchema>;
export type AiAnalysis = z.infer<typeof AiAnalysisSchema>;
export type AiAnalysesResponse = z.infer<typeof AiAnalysesResponseSchema>;
export type LearnerInsight = z.infer<typeof LearnerInsightSchema>;
export type NextCourse = z.infer<typeof NextCourseSchema>;
