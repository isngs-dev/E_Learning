import type { CurrentUser } from '@elearning/contracts';
import { useQuery } from '@tanstack/react-query';
import { sessionQuery } from './session.ts';

/** The signed-in user. Only for screens rendered inside `RequireRole`. */
export function useCurrentUser(): CurrentUser {
  const { data } = useQuery(sessionQuery);
  if (data === null || data === undefined)
    throw new Error('useCurrentUser used outside RequireRole');
  return data;
}
