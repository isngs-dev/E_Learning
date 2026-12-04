import { z } from 'zod';
import { CourseStatusSchema } from './courses.ts';
import { PersonNameSchema, UserStatusSchema } from './users.ts';

export const UpdateUserRequestSchema = z.object({ name: PersonNameSchema });

export const BatchStatusSchema = z.enum(['ACTIVE', 'ARCHIVED']);

export const BatchInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120, 'Use at most 120 characters'),
  description: z.string().trim().max(2000, 'Use at most 2,000 characters').default(''),
});

export const BatchSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  status: BatchStatusSchema,
  enrolmentCount: z.number().int(),
  createdAt: z.iso.datetime({ offset: true }),
});

export const BatchListQuerySchema = z.object({ status: BatchStatusSchema.optional() });
export const BatchListResponseSchema = z.object({ items: z.array(BatchSchema) });

export const EnrolmentStatusSchema = z.enum(['ACTIVE', 'COMPLETED', 'WITHDRAWN']);

export const EnrolmentSchema = z.object({
  id: z.uuid(),
  status: EnrolmentStatusSchema,
  enrolledAt: z.iso.datetime({ offset: true }),
  completedAt: z.iso.datetime({ offset: true }).nullable(),
  course: z.object({
    id: z.uuid(),
    code: z.string(),
    title: z.string(),
    status: CourseStatusSchema,
  }),
  learner: z.object({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    status: UserStatusSchema,
  }),
  batch: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});

export const ENROLMENT_SORT_FIELDS = ['learner', 'course', 'enrolledAt'] as const;

export const EnrolmentListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  courseId: z.uuid().optional(),
  learnerId: z.uuid().optional(),
  batchId: z.uuid().optional(),
  status: EnrolmentStatusSchema.optional(),
  sort: z.enum(ENROLMENT_SORT_FIELDS).default('enrolledAt'),
  direction: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const EnrolmentListResponseSchema = z.object({
  items: z.array(EnrolmentSchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

export const MAX_ENROL_AT_ONCE = 100;

export const EnrolRequestSchema = z.object({
  learnerIds: z
    .array(z.uuid())
    .min(1, 'Choose at least one learner')
    .max(MAX_ENROL_AT_ONCE, `Choose at most ${String(MAX_ENROL_AT_ONCE)} learners at a time`)
    .refine((ids) => new Set(ids).size === ids.length, 'Each learner may appear only once'),
  batchId: z.uuid().nullable().default(null),
});

export const EnrolResponseSchema = z.object({
  enrolled: z.number().int(),
  restored: z.number().int(),
  alreadyEnrolled: z.number().int(),
});

export const UpdateEnrolmentRequestSchema = z.object({ batchId: z.uuid().nullable() });

export type UpdateUserRequest = z.infer<typeof UpdateUserRequestSchema>;
export type BatchStatus = z.infer<typeof BatchStatusSchema>;
export type BatchInput = z.input<typeof BatchInputSchema>;
export type Batch = z.infer<typeof BatchSchema>;
export type BatchListResponse = z.infer<typeof BatchListResponseSchema>;
export type EnrolmentStatus = z.infer<typeof EnrolmentStatusSchema>;
export type Enrolment = z.infer<typeof EnrolmentSchema>;
export type EnrolmentListQuery = z.input<typeof EnrolmentListQuerySchema>;
export type EnrolmentListResponse = z.infer<typeof EnrolmentListResponseSchema>;
export type EnrolRequest = z.input<typeof EnrolRequestSchema>;
export type EnrolResponse = z.infer<typeof EnrolResponseSchema>;
