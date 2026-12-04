import { STATUS_CODES } from 'node:http';
import type { ProblemDetails } from '@elearning/contracts';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { AppError } from '../lib/errors.ts';

const PROBLEM_CONTENT_TYPE = 'application/problem+json; charset=utf-8';

function problem(
  request: FastifyRequest,
  status: number,
  fields: Partial<Omit<ProblemDetails, 'status' | 'requestId'>> = {},
): ProblemDetails {
  return {
    type: fields.type ?? 'about:blank',
    title: fields.title ?? STATUS_CODES[status] ?? 'Error',
    status,
    ...(fields.detail === undefined ? {} : { detail: fields.detail }),
    ...(fields.errors === undefined ? {} : { errors: fields.errors }),
    requestId: request.id,
  };
}

export function sendProblem(reply: FastifyReply, body: ProblemDetails): FastifyReply {
  return reply.status(body.status).type(PROBLEM_CONTENT_TYPE).send(body);
}

/**
 * Maps every error to RFC 9457 problem details. Stack traces, SQL and provider
 * messages are logged server-side only and never returned to the client.
 */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return sendProblem(
        reply,
        problem(request, 400, {
          type: 'urn:elearning:problem:validation-failed',
          title: 'The request is invalid',
          errors: error.validation.map((issue) => ({
            path: issue.instancePath || '/',
            message: issue.message ?? 'Invalid value',
          })),
        }),
      );
    }

    if (error instanceof AppError) {
      return sendProblem(
        reply,
        problem(request, error.status, {
          type: `urn:elearning:problem:${error.code}`,
          detail: error.message,
          ...(error.fieldErrors === undefined ? {} : { errors: [...error.fieldErrors] }),
        }),
      );
    }

    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      // Framework-level client errors (malformed JSON, body too large, unsupported media type).
      request.log.info({ err: error }, 'client error');
      return sendProblem(reply, problem(request, status));
    }

    request.log.error({ err: error }, 'unhandled error');
    return sendProblem(reply, problem(request, 500, { title: 'Something went wrong' }));
  });
}

export function notFoundProblem(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return sendProblem(reply, problem(request, 404, { title: 'Not found' }));
}
