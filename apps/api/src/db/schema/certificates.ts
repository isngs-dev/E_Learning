import { pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { enrolments } from './courses.ts';
import { users } from './identity.ts';
import { primaryId } from './types.ts';

export const certificateStatus = pgEnum('certificate_status', ['ISSUED', 'REVOKED']);

/**
 * Course certificates (Sprint 8, D-07). One per enrolment, issued by the system when the
 * criteria are met; never deleted. Name and title are kept as they were at issue, so the
 * certificate and its PDF never change afterwards.
 */
export const certificates = pgTable('certificates', {
  id: primaryId(),
  /** Random, non-sequential, shown on the PDF and used for public verification (D-25). */
  reference: text().notNull().unique(),
  enrolmentId: uuid()
    .notNull()
    .unique()
    .references(() => enrolments.id, { onDelete: 'restrict' }),
  learnerName: text().notNull(),
  courseTitle: text().notNull(),
  issuedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  status: certificateStatus().notNull().default('ISSUED'),
  revokedAt: timestamp({ withTimezone: true }),
  revokedBy: uuid().references(() => users.id, { onDelete: 'restrict' }),
  revokedReason: text(),
});
