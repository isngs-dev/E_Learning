import { z } from 'zod';
import { CourseStatusSchema } from './courses.ts';

/**
 * Admin overview (R-DSH-01). Course figures are the course analytics summary for all current
 * enrolments, so the two always agree. Percentages are 2-decimal strings (docs/SCORING.md).
 */
export const AdminDashboardSchema = z.object({
  learners: z.object({
    active: z.number().int(),
    invited: z.number().int(),
    deactivated: z.number().int(),
  }),
  courses: z.object({
    draft: z.number().int(),
    published: z.number().int(),
    deactivated: z.number().int(),
  }),
  enrolments: z.object({ current: z.number().int(), withdrawn: z.number().int() }),
  certificates: z.object({ issued: z.number().int(), revoked: z.number().int() }),
  /** Submitted attempts with answers still to grade. */
  awaitingGrading: z.number().int(),
  /** Published and deactivated courses, by title. */
  rows: z.array(
    z.object({
      course: z.object({ id: z.uuid(), title: z.string(), status: CourseStatusSchema }),
      learners: z.number().int(),
      averageProgress: z.string().nullable(),
      averagePre: z.string().nullable(),
      averagePost: z.string().nullable(),
      averageChange: z.string().nullable(),
      postResults: z.number().int(),
      postPassed: z.number().int(),
      /** Valid certificates of current enrolments. */
      certificates: z.number().int(),
    }),
  ),
});

export type AdminDashboard = z.infer<typeof AdminDashboardSchema>;
