import {
  UserListResponseSchema,
  UserSummarySchema,
  type InviteUserRequest,
  type UserListQuery,
} from '@elearning/contracts';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { getJson, postJson, putJson, queryString } from '../../lib/api-client.ts';

export const USERS_KEY = ['admin', 'users'] as const;

export function usersQuery(query: UserListQuery) {
  return queryOptions({
    queryKey: [...USERS_KEY, query],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/users?${queryString(query)}`, {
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

export function userQuery(id: string) {
  return queryOptions({
    queryKey: [...USERS_KEY, 'detail', id],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/admin/users/${encodeURIComponent(id)}`, {
        schema: UserSummarySchema,
        signal,
      }),
  });
}

export function renameUser(id: string, name: string) {
  return putJson(`/api/v1/admin/users/${encodeURIComponent(id)}`, { name }, UserSummarySchema);
}
