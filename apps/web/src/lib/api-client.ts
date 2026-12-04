import type { z } from 'zod';

export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

interface GetJsonOptions<T extends z.ZodType> {
  schema: T;
  /** Non-2xx statuses whose body is still a valid, expected response (e.g. 503 readiness). */
  acceptStatuses?: readonly number[];
  signal?: AbortSignal | undefined;
}

/** Same-origin JSON GET with runtime validation of the response body. */
export async function getJson<T extends z.ZodType>(
  path: string,
  { schema, acceptStatuses = [], signal }: GetJsonOptions<T>,
): Promise<z.infer<T>> {
  let response: Response;
  try {
    response = await fetch(path, {
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
      ...(signal === undefined ? {} : { signal }),
    });
  } catch {
    throw new ApiError('The server could not be reached.');
  }
  if (!response.ok && !acceptStatuses.includes(response.status)) {
    throw new ApiError(`Unexpected response (${response.status}).`, response.status);
  }
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) {
    throw new ApiError('The server returned an unexpected response.', response.status);
  }
  return parsed.data;
}
