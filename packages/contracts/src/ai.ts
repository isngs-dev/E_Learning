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

/** An approved analysis as the learner sees it. */
export const LearnerInsightSchema = AiInsightSchema.extend({ approvedAt: timestamp });

export type AiInsight = z.infer<typeof AiInsightSchema>;
export type AiAnalysisStatus = z.infer<typeof AiAnalysisStatusSchema>;
export type AiFailure = z.infer<typeof AiFailureSchema>;
export type AiAnalysis = z.infer<typeof AiAnalysisSchema>;
export type AiAnalysesResponse = z.infer<typeof AiAnalysesResponseSchema>;
export type LearnerInsight = z.infer<typeof LearnerInsightSchema>;
