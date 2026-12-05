import { ProblemDetailsSchema, type ProblemDetails } from '@elearning/contracts';
import type { z } from 'zod';

const GENERIC_MESSAGES: Record<number, string> = {
  401: 'Sign in to continue.',
  403: 'You do not have permission to do this.',
  404: 'This item could not be found.',
  429: 'Too many attempts. Wait a few minutes and try again.',
};

export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly status: number | undefined;
  readonly problem: ProblemDetails | undefined;

  constructor(message: string, status?: number, problem?: ProblemDetails) {
    super(message);
    this.status = status;
    this.problem = problem;
  }

  /** Problem type without its URN prefix, e.g. "invalid-credentials". */
  get code(): string | undefined {
    return this.problem?.type.replace('urn:elearning:problem:', '');
  }

  /** Field errors keyed by form field name, for React Aria `Form validationErrors`. */
  get fieldErrors(): Record<string, string> {
    return Object.fromEntries(
      (this.problem?.errors ?? []).map((e) => [e.path.replace(/^\//, ''), e.message]),
    );
  }
}

async function request(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, { credentials: 'same-origin', ...init });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError('The server could not be reached. Check your connection and try again.');
  }
}

async function errorFrom(response: Response): Promise<ApiError> {
  const parsed = ProblemDetailsSchema.safeParse(await response.json().catch(() => undefined));
  const problem = parsed.success ? parsed.data : undefined;
  const message =
    problem?.detail ??
    GENERIC_MESSAGES[response.status] ??
    'Something went wrong. Try again in a moment.';
  return new ApiError(message, response.status, problem);
}

async function parseBody<T extends z.ZodType>(response: Response, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success)
    throw new ApiError('The server returned an unexpected response.', response.status);
  return parsed.data;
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
  const response = await request(path, {
    headers: { accept: 'application/json' },
    ...(signal === undefined ? {} : { signal }),
  });
  if (!response.ok && !acceptStatuses.includes(response.status)) throw await errorFrom(response);
  return parseBody(response, schema);
}

type Method = 'POST' | 'PUT' | 'DELETE';

async function sendJson(
  method: Method,
  path: string,
  body: unknown,
  schema?: z.ZodType,
): Promise<unknown> {
  const response = await request(path, {
    method,
    // No content type without a body: Fastify rejects an empty JSON body.
    ...(body === undefined
      ? { headers: { accept: 'application/json' } }
      : {
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
  });
  if (!response.ok) throw await errorFrom(response);
  return schema === undefined ? undefined : parseBody(response, schema);
}

/** Same-origin JSON POST. Returns the validated body, or undefined when no schema is given. */
export async function postJson<T extends z.ZodType>(
  path: string,
  body: unknown,
  schema: T,
): Promise<z.infer<T>>;
export async function postJson(path: string, body?: unknown): Promise<undefined>;
export async function postJson(
  path: string,
  body: unknown = {},
  schema?: z.ZodType,
): Promise<unknown> {
  return sendJson('POST', path, body, schema);
}

/** Same-origin JSON PUT. Returns the validated body, or undefined when no schema is given. */
export async function putJson<T extends z.ZodType>(
  path: string,
  body: unknown,
  schema: T,
): Promise<z.infer<T>>;
export async function putJson(path: string, body?: unknown): Promise<undefined>;
export async function putJson(
  path: string,
  body: unknown = {},
  schema?: z.ZodType,
): Promise<unknown> {
  return sendJson('PUT', path, body, schema);
}

/** Same-origin DELETE without a response body. */
export async function deleteJson(path: string): Promise<void> {
  await sendJson('DELETE', path, undefined);
}

/** Same-origin DELETE with a validated response body. */
export async function deleteJsonAs<T extends z.ZodType>(
  path: string,
  schema: T,
): Promise<z.infer<T>> {
  return sendJson('DELETE', path, undefined, schema) as Promise<z.infer<T>>;
}

/** Reads a form's fields as strings. */
export function formValues(form: HTMLFormElement): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of new FormData(form)) {
    if (typeof value === 'string') values[key] = value;
  }
  return values;
}

/** Query string from a list query, leaving out empty values. */
export function queryString(query: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query) as [
    string,
    string | number | null | undefined,
  ][]) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  return params.toString();
}
