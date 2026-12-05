import { SessionResponseSchema, type CurrentUser, type Role } from '@elearning/contracts';
import { queryOptions } from '@tanstack/react-query';
import { ApiError, getJson } from '../../lib/api-client.ts';

export const SESSION_KEY = ['session'] as const;

/** The signed-in user, or null when signed out. The server remains the authority. */
export const sessionQuery = queryOptions({
  queryKey: SESSION_KEY,
  queryFn: async ({ signal }): Promise<CurrentUser | null> => {
    try {
      return (await getJson('/api/v1/me', { schema: SessionResponseSchema, signal })).user;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null;
      throw error;
    }
  },
  staleTime: Infinity,
  retry: false,
});

export function homeFor(role: Role): string {
  return role === 'ADMIN' ? '/admin/dashboard' : '/learner/courses';
}

/** Accepts only same-site relative paths, so `?next=` cannot redirect off-site. */
export function safeNextPath(next: string | null): string | null {
  if (next === null || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\'))
    return null;
  return next;
}

/** A 401 from a protected API means the session has ended (idle timeout, revocation). */
export function isSessionEnded(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'authentication-required';
}

/**
 * Set when an API call finds the session gone, so sign-in can say why the user is
 * there. Cleared on the next successful sign-in.
 */
export const sessionEndNotice = { shown: false };
