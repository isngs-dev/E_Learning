import { z } from 'zod';

const timestamp = z.iso.datetime({ offset: true });

/** D-48: a learner was added to a batch for one of their courses. */
export const NotificationSchema = z.object({
  id: z.uuid(),
  kind: z.literal('BATCH_ADDED'),
  batchName: z.string(),
  courseId: z.uuid(),
  courseTitle: z.string(),
  createdAt: timestamp,
  read: z.boolean(),
});

export const NotificationListResponseSchema = z.object({
  items: z.array(NotificationSchema),
  unread: z.number().int(),
});

export type Notification = z.infer<typeof NotificationSchema>;
export type NotificationListResponse = z.infer<typeof NotificationListResponseSchema>;
