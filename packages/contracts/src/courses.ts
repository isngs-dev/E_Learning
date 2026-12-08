import { z } from 'zod';
import { LearnerAssessmentSummarySchema } from './attempts.ts';
import { LearnerInsightSchema, NextCourseSchema } from './ai.ts';
import { CertificateSchema } from './certificates.ts';

const MIB = 1_048_576;

/**
 * Allowed upload types (D-20). The extension decides the type; the worker then
 * checks the file's signature before anyone can open it.
 */
export const FILE_TYPES = {
  pdf: { mimeType: 'application/pdf', kind: 'PDF', maxBytes: 100 * MIB },
  docx: {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    kind: 'DOCUMENT',
    maxBytes: 100 * MIB,
  },
  pptx: {
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    kind: 'DOCUMENT',
    maxBytes: 100 * MIB,
  },
  xlsx: {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    kind: 'DOCUMENT',
    maxBytes: 100 * MIB,
  },
  mp4: { mimeType: 'video/mp4', kind: 'VIDEO', maxBytes: 2048 * MIB },
  webm: { mimeType: 'video/webm', kind: 'VIDEO', maxBytes: 2048 * MIB },
} as const;

export type FileExtension = keyof typeof FILE_TYPES;

/** Lower-case extension of an allowed filename, or null. */
export function fileExtension(filename: string): FileExtension | null {
  const ext = /\.([A-Za-z0-9]+)$/.exec(filename)?.[1]?.toLowerCase();
  return ext !== undefined && Object.hasOwn(FILE_TYPES, ext) ? (ext as FileExtension) : null;
}

export const ResourceKindSchema = z.enum(['VIDEO', 'PDF', 'DOCUMENT']);
export const CourseStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'DEACTIVATED']);
export const FileStatusSchema = z.enum(['QUARANTINED', 'AVAILABLE', 'REJECTED']);
export type ResourceKind = z.infer<typeof ResourceKindSchema>;
export type CourseStatus = z.infer<typeof CourseStatusSchema>;
export type FileStatus = z.infer<typeof FileStatusSchema>;

const timestamp = z.iso.datetime({ offset: true });
const title = (max: number) =>
  z.string().trim().min(1, 'Enter a title').max(max, `Use at most ${max} characters`);
const optionalText = (max: number) =>
  z.string().trim().max(max, `Use at most ${max} characters`).default('');

export const CourseInputSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, 'Use at least 2 characters')
    .max(32, 'Use at most 32 characters')
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
      'Use letters, numbers, dots, dashes or underscores, starting with a letter or number',
    ),
  title: title(200),
  summary: optionalText(500),
  description: optionalText(10_000),
});

export const ItemInputSchema = z.object({ title: title(200), description: optionalText(2_000) });

export const MoveRequestSchema = z.object({ direction: z.enum(['up', 'down']) });

export const IdParamsSchema = z.object({ id: z.uuid() });

export const COURSE_SORT_FIELDS = ['title', 'code', 'updatedAt'] as const;

export const CourseListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: CourseStatusSchema.optional(),
  sort: z.enum(COURSE_SORT_FIELDS).default('updatedAt'),
  direction: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const CourseSummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  title: z.string(),
  status: CourseStatusSchema,
  moduleCount: z.number().int(),
  publishedAt: timestamp.nullable(),
  updatedAt: timestamp,
});

export const CourseListResponseSchema = z.object({
  items: z.array(CourseSummarySchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

export const AdminResourceSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  kind: ResourceKindSchema,
  isRequired: z.boolean(),
  file: z.object({
    name: z.string(),
    sizeBytes: z.number().int(),
    status: FileStatusSchema,
    rejectionReason: z.string().nullable(),
  }),
});

const moduleOutline = <R extends z.ZodType>(resource: R) =>
  z.object({
    id: z.uuid(),
    title: z.string(),
    description: z.string(),
    topics: z.array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        description: z.string(),
        resources: z.array(resource),
      }),
    ),
  });

const outline = <R extends z.ZodType>(resource: R) => z.array(moduleOutline(resource));

export const AdminCourseSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  title: z.string(),
  summary: z.string(),
  description: z.string(),
  status: CourseStatusSchema,
  publishedAt: timestamp.nullable(),
  updatedAt: timestamp,
  modules: outline(AdminResourceSchema),
});

export const UploadStartRequestSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  sizeBytes: z.number().int().min(1),
});

export const UploadStartResponseSchema = z.object({
  fileId: z.uuid(),
  partSize: z.number().int(),
  partCount: z.number().int(),
});

export const UploadPartsRequestSchema = z.object({
  partNumbers: z.array(z.number().int().min(1).max(10_000)).min(1).max(50),
});

export const UploadPartsResponseSchema = z.object({
  parts: z.array(z.object({ partNumber: z.number().int(), url: z.url() })),
});

export const ResourceInputSchema = ItemInputSchema.extend({ isRequired: z.boolean() });

export const UploadCompleteRequestSchema = ResourceInputSchema.extend({
  topicId: z.uuid(),
  parts: z
    .array(z.object({ partNumber: z.number().int().min(1).max(10_000), etag: z.string().min(1) }))
    .min(1)
    .max(10_000),
});

/** Done ÷ total as a whole percent rounded down; `percent` is null when nothing counts
 * (docs/SCORING.md). */
export const ProgressSchema = z.object({
  done: z.number().int().min(0),
  total: z.number().int().min(0),
  percent: z.number().int().min(0).max(100).nullable(),
});

export const LearnerResourceSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  kind: ResourceKindSchema,
  isRequired: z.boolean(),
  fileName: z.string(),
  sizeBytes: z.number().int(),
  /** Marked complete by the learner (D-12). */
  completed: z.boolean(),
});

export const LearnerCourseSummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  title: z.string(),
  summary: z.string(),
  status: CourseStatusSchema,
  enrolledAt: z.iso.datetime({ offset: true }),
  progress: ProgressSchema,
  /** Assessments the learner can start or continue now. */
  openAssessments: z.number().int().min(0),
  /** Issued or revoked; null until the criteria are met (D-07). */
  certificate: CertificateSchema.nullable(),
});

export const LearnerCourseListResponseSchema = z.object({
  items: z.array(LearnerCourseSummarySchema),
  /** Courses the AI suggested when the learner finished a course; published and not joined. */
  suggestions: z.array(NextCourseSchema),
});

export const LearnerCourseSchema = LearnerCourseSummarySchema.extend({
  description: z.string(),
  /** A locked module (D-13) comes without topics; `lockedReason` says what opens it. */
  modules: z.array(
    moduleOutline(LearnerResourceSchema).extend({
      locked: z.boolean(),
      lockedReason: z.string().nullable(),
      progress: ProgressSchema,
    }),
  ),
  assessments: z.array(LearnerAssessmentSummarySchema),
  /** The latest AI analysis the learner may see (D-05); advisory only. */
  insight: LearnerInsightSchema.nullable(),
});

/** D-26 revised: every published course, as a learner browsing the catalogue sees it. */
export const CatalogueCourseSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  title: z.string(),
  summary: z.string(),
  description: z.string(),
  modules: z.array(z.object({ title: z.string(), topics: z.array(z.string()) })),
  /** NONE: not enrolled; WITHDRAWN: an Admin withdrew them; enrolling again restores it. */
  enrolment: z.enum(['NONE', 'ACTIVE', 'COMPLETED', 'WITHDRAWN']),
});

export const CatalogueResponseSchema = z.object({ items: z.array(CatalogueCourseSchema) });

export type CatalogueCourse = z.infer<typeof CatalogueCourseSchema>;
export type CatalogueResponse = z.infer<typeof CatalogueResponseSchema>;
export type CourseInput = z.input<typeof CourseInputSchema>;
export type ItemInput = z.input<typeof ItemInputSchema>;
export type ResourceInput = z.infer<typeof ResourceInputSchema>;
export type CourseListQuery = z.input<typeof CourseListQuerySchema>;
export type CourseSummary = z.infer<typeof CourseSummarySchema>;
export type CourseListResponse = z.infer<typeof CourseListResponseSchema>;
export type AdminCourse = z.infer<typeof AdminCourseSchema>;
export type AdminResource = z.infer<typeof AdminResourceSchema>;
export type UploadStartResponse = z.infer<typeof UploadStartResponseSchema>;
export type UploadPartsResponse = z.infer<typeof UploadPartsResponseSchema>;
export type UploadCompleteRequest = z.infer<typeof UploadCompleteRequestSchema>;
export type Progress = z.infer<typeof ProgressSchema>;
export type LearnerResource = z.infer<typeof LearnerResourceSchema>;
export type LearnerCourseSummary = z.infer<typeof LearnerCourseSummarySchema>;
export type LearnerCourse = z.infer<typeof LearnerCourseSchema>;
export type LearnerCourseListResponse = z.infer<typeof LearnerCourseListResponseSchema>;
