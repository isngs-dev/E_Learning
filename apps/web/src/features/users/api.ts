import {
  UserListResponseSchema,
  UserSummarySchema,
  type InviteUserRequest,
  type UserListQuery,
} from '@elearning/contracts';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { getJson, postJson } from '../../lib/api-client.ts';

export const USERS_KEY = ['admin', 'users'] as const;

export function usersQuery(query: UserListQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query) as [string, string | number | undefined][]) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return queryOptions({
    queryKey: [...USERS_KEY, query],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/users?${params.toString()}`, {
        schema: UserListResponseSchema,
        signal,
      }),
    placeholderData: keepPreviousData,
  });
}

export type UserAction = 'deactivate' | 'reactivate' | 'resend-invitation';

export function inviteUser(body: InviteUserRequest) {
  return postJson('/api/v1/admin/users', body, UserSummarySchema);
}

export function runUserAction(id: string, action: UserAction) {
  return postJson(`/api/v1/admin/users/${encodeURIComponent(id)}/${action}`, {}, UserSummarySchema);
}
