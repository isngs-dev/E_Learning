import { z } from 'zod';
import { AssessmentStageSchema, QuestionContentSchema } from './assessments.ts';

const timestamp = z.iso.datetime({ offset: true });

// ---------------------------------------------------------------------------
// What learners see of a question: never the answer key or rubric (R-ASM-07).
// ---------------------------------------------------------------------------

const learnerOptions = z.array(z.object({ id: z.uuid(), text: z.string() }));

export const LearnerQuestionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('SINGLE_CHOICE'), stem: z.string(), options: learnerOptions }),
  z.object({ type: z.literal('MULTIPLE_SELECT'), stem: z.string(), options: learnerOptions }),
  z.object({ type: z.literal('TRUE_FALSE'), stem: z.string() }),
  z.object({ type: z.literal('DESCRIPTIVE'), stem: z.string() }),
]);

/** A learner's answer, one shape per format. Checked against the item on the server. */
export const AnswerSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('SINGLE_CHOICE'), optionId: z.uuid() }),
  z.object({
    type: z.literal('MULTIPLE_SELECT'),
    optionIds: z
      .array(z.uuid())
      .max(10)
      .refine((ids) => new Set(ids).size === ids.length, 'Choose each option once'),
  }),
  z.object({ type: z.literal('TRUE_FALSE'), value: z.boolean() }),
  z.object({
    type: z.literal('DESCRIPTIVE'),
    text: z.string().max(20_000, 'Use at most 20,000 characters'),
  }),
]);

/** `null` clears the answer. */
export const SaveResponseRequestSchema = z.object({ answer: AnswerSchema.nullable() });
export const SavedResponseSchema = z.object({ savedAt: timestamp });

export const AttemptStatusSchema = z.enum(['IN_PROGRESS', 'PENDING_REVIEW', 'GRADED']);

export const ResultSchema = z.object({
  marks: z.number().int(),
  maxMarks: z.number().int(),
  /** Rounded half up to 2 decimals, e.g. "66.67". */
  percentage: z.string(),
  passed: z.boolean(),
});

export const LearnerAttemptSummarySchema = z.object({
  id: z.uuid(),
  attemptNo: z.number().int(),
  status: AttemptStatusSchema,
  submittedAt: timestamp.nullable(),
  /** Null until the attempt is graded and its result released. */
  result: ResultSchema.nullable(),
});

/**
 * LOCKED: an earlier stage must be submitted first (D-13). CLOSED: the course no longer
 * takes attempts. AVAILABLE: an attempt can start. IN_PROGRESS. DONE: no attempt left.
 */
export const AvailabilitySchema = z.enum(['LOCKED', 'CLOSED', 'AVAILABLE', 'IN_PROGRESS', 'DONE']);

export const LearnerAssessmentSummarySchema = z.object({
  id: z.uuid(),
  stage: AssessmentStageSchema,
  moduleId: z.uuid().nullable(),
  title: z.string(),
  state: AvailabilitySchema,
  lockedReason: z.string().nullable(),
  /** The most recent submitted attempt, if any. */
  latest: LearnerAttemptSummarySchema.nullable(),
});

export const LearnerItemSchema = z.object({
  id: z.uuid(),
  position: z.number().int(),
  marks: z.number().int(),
  question: LearnerQuestionSchema,
  answer: AnswerSchema.nullable(),
});

export const LearnerAssessmentSchema = LearnerAssessmentSummarySchema.extend({
  courseId: z.uuid(),
  courseTitle: z.string(),
  moduleTitle: z.string().nullable(),
  questionCount: z.number().int(),
  totalMarks: z.number().int(),
  attemptsAllowed: z.number().int(),
  attemptsUsed: z.number().int(),
  /** Time limit of the version a new or current attempt uses; null when untimed. */
  timeLimitMinutes: z.number().int().nullable(),
  /** The attempt in progress, with the learner's saved answers. */
  attempt: z
    .object({
      id: z.uuid(),
      attemptNo: z.number().int(),
      deadlineAt: timestamp.nullable(),
      /** Seconds left, measured on the server so the learner's clock does not matter. */
      secondsLeft: z.number().int().nullable(),
      items: z.array(LearnerItemSchema),
    })
    .nullable(),
});

// ---------------------------------------------------------------------------
// Admin: grading queue, attempt review, attempts per assessment
// ---------------------------------------------------------------------------

const person = z.object({ id: z.uuid(), name: z.string(), email: z.string() });
const adminResult = ResultSchema.extend({ releasedAt: timestamp.nullable() });

export const GradingQueueResponseSchema = z.object({
  items: z.array(
    z.object({
      attemptId: z.uuid(),
      learner: person,
      courseTitle: z.string(),
      assessmentId: z.uuid(),
      assessmentTitle: z.string(),
      versionNo: z.number().int(),
      submittedAt: timestamp,
    }),
  ),
});

export const AdminAttemptSchema = z.object({
  id: z.uuid(),
  attemptNo: z.number().int(),
  status: AttemptStatusSchema,
  learner: person,
  assessment: z.object({
    id: z.uuid(),
    title: z.string(),
    courseId: z.uuid(),
    courseTitle: z.string(),
  }),
  versionNo: z.number().int(),
  passMarkPercent: z.number().int(),
  timeLimitMinutes: z.number().int().nullable(),
  submittedAt: timestamp.nullable(),
  /** True when the server submitted the attempt because its time ran out. */
  timedOut: z.boolean(),
  result: adminResult.nullable(),
  items: z.array(
    z.object({
      id: z.uuid(),
      position: z.number().int(),
      marks: z.number().int(),
      question: QuestionContentSchema,
      answer: AnswerSchema.nullable(),
      grade: z
        .object({
          /** AI: marked by the AI against the rubric and final (D-49). */
          method: z.enum(['AUTO', 'MANUAL', 'AI']),
          awardedMarks: z.number().int(),
          comment: z.string(),
          gradedAt: timestamp,
          graderName: z.string().nullable(),
        })
        .nullable(),
    }),
  ),
});

export const GradeRequestSchema = z.object({
  grades: z
    .array(
      z.object({
        itemId: z.uuid(),
        awardedMarks: z.number().int('Use whole marks').min(0, 'Use 0 or more'),
        comment: z.string().trim().max(2000, 'Use at most 2000 characters').default(''),
      }),
    )
    .min(1)
    .max(200),
});

export const AssessmentAttemptsResponseSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      attemptNo: z.number().int(),
      learner: person,
      enrolmentId: z.uuid(),
      versionNo: z.number().int(),
      status: AttemptStatusSchema,
      submittedAt: timestamp.nullable(),
      result: adminResult.nullable(),
      /** True on the learner's latest attempt when every allowed attempt is used. */
      canGrantAttempt: z.boolean(),
    }),
  ),
});

export const GrantAttemptRequestSchema = z.object({ enrolmentId: z.uuid() });

export type LearnerQuestion = z.infer<typeof LearnerQuestionSchema>;
export type Answer = z.infer<typeof AnswerSchema>;
export type SavedResponse = z.infer<typeof SavedResponseSchema>;
export type AttemptStatus = z.infer<typeof AttemptStatusSchema>;
export type Result = z.infer<typeof ResultSchema>;
export type Availability = z.infer<typeof AvailabilitySchema>;
export type LearnerAttemptSummary = z.infer<typeof LearnerAttemptSummarySchema>;
export type LearnerAssessmentSummary = z.infer<typeof LearnerAssessmentSummarySchema>;
export type LearnerItem = z.infer<typeof LearnerItemSchema>;
export type LearnerAssessment = z.infer<typeof LearnerAssessmentSchema>;
export type GradingQueueResponse = z.infer<typeof GradingQueueResponseSchema>;
export type AdminAttempt = z.infer<typeof AdminAttemptSchema>;
export type GradeRequest = z.input<typeof GradeRequestSchema>;
export type AssessmentAttemptsResponse = z.infer<typeof AssessmentAttemptsResponseSchema>;
