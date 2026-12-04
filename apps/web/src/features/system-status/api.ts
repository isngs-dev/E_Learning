import { ReadinessResponseSchema } from '@elearning/contracts';
import { queryOptions } from '@tanstack/react-query';
import { getJson } from '../../lib/api-client.ts';

export const readinessQuery = queryOptions({
  queryKey: ['system', 'readiness'],
  queryFn: ({ signal }) =>
    getJson('/health/ready', { schema: ReadinessResponseSchema, acceptStatuses: [503], signal }),
  retry: false,
});
