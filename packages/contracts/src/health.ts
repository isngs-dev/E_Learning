import { z } from 'zod';

export const ComponentStatusSchema = z.enum(['ok', 'unavailable']);

export const LivenessResponseSchema = z.object({
  status: z.literal('ok'),
});

/** Readiness of the service and its dependencies. Never includes error detail. */
export const ReadinessResponseSchema = z.object({
  status: ComponentStatusSchema,
  checks: z.object({
    database: ComponentStatusSchema,
  }),
});

export type ComponentStatus = z.infer<typeof ComponentStatusSchema>;
export type LivenessResponse = z.infer<typeof LivenessResponseSchema>;
export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;
