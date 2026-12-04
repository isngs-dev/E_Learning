import { z } from 'zod';
import { EmailSchema, RoleSchema } from './auth.ts';

export const UserStatusSchema = z.enum(['INVITED', 'ACTIVE', 'DEACTIVATED']);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const PersonNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a name')
  .max(120, 'Use at most 120 characters');

export const InviteUserRequestSchema = z.object({
  name: PersonNameSchema,
  email: EmailSchema,
  role: RoleSchema,
});

export const UserSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  role: RoleSchema,
  status: UserStatusSchema,
  lastSignInAt: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
});

export const USER_SORT_FIELDS = ['name', 'email', 'createdAt', 'lastSignInAt'] as const;

export const UserListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  role: RoleSchema.optional(),
  status: UserStatusSchema.optional(),
  sort: z.enum(USER_SORT_FIELDS).default('name'),
  direction: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const UserListResponseSchema = z.object({
  items: z.array(UserSummarySchema),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});

export const UserIdParamsSchema = z.object({ id: z.uuid() });

export type InviteUserRequest = z.infer<typeof InviteUserRequestSchema>;
export type UserSummary = z.infer<typeof UserSummarySchema>;
export type UserListQuery = z.input<typeof UserListQuerySchema>;
export type UserListResponse = z.infer<typeof UserListResponseSchema>;
