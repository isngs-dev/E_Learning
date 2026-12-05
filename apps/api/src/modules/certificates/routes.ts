import {
  CertificateSchema,
  CertificateVerificationSchema,
  IdParamsSchema,
  ReferenceParamsSchema,
  RevokeCertificateSchema,
} from '@elearning/contracts';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Database } from '../../db/client.ts';
import { AppError } from '../../lib/errors.ts';
import { consumeRateLimit, type RateLimitRule } from '../../lib/rate-limit.ts';
import { contentDisposition } from '../courses/delivery.ts';
import { actorOf } from '../courses/routes.ts';
import { requireAuth } from '../identity/access.ts';
import {
  adminCertificatePdf,
  type CertificateSettings,
  enrolmentCertificate,
  learnerCertificatePdf,
  revokeCertificate,
  verifyCertificate,
} from './service.ts';

export interface CertificateRouteOptions {
  database: Database;
  settings: CertificateSettings;
}

/** Public verification, per client address (D-25). */
export const VERIFY_LIMIT: RateLimitRule = { limit: 30, windowSeconds: 60 };

const PdfSchema = z.any().describe('PDF document');

function sendPdf(reply: FastifyReply, { filename, pdf }: { filename: string; pdf: Buffer }) {
  return reply
    .header('content-type', 'application/pdf')
    .header('content-disposition', contentDisposition('attachment', filename))
    .header('cache-control', 'private, no-store')
    .send(pdf);
}

export const certificateRoutes: FastifyPluginCallbackZod<CertificateRouteOptions> = (
  app,
  { database, settings },
  done,
) => {
  const tags = ['certificates'];

  app.get(
    '/api/v1/learner/certificates/:id/pdf',
    {
      config: { access: 'learner' },
      schema: {
        summary: 'Download one of my certificates as a PDF',
        tags,
        params: IdParamsSchema,
        response: { 200: PdfSchema },
      },
    },
    async (request, reply) =>
      sendPdf(
        reply,
        await learnerCertificatePdf(
          database.db,
          settings,
          requireAuth(request).user.id,
          request.params.id,
        ),
      ),
  );

  app.get(
    '/api/v1/admin/enrolments/:id/certificate',
    {
      config: { access: 'admin' },
      schema: {
        summary: 'The certificate of one enrolment, if issued',
        tags,
        params: IdParamsSchema,
        response: { 200: z.object({ certificate: CertificateSchema.nullable() }) },
      },
    },
    async (request) => enrolmentCertificate(database.db, request.params.id),
  );

  app.get(
    '/api/v1/admin/certificates/:id/pdf',
    {
      config: { access: 'admin' },
      schema: {
        summary: 'Download a certificate as a PDF',
        tags,
        params: IdParamsSchema,
        response: { 200: PdfSchema },
      },
    },
    async (request, reply) =>
      sendPdf(reply, await adminCertificatePdf(database.db, settings, request.params.id)),
  );

  app.post(
    '/api/v1/admin/certificates/:id/revoke',
    {
      config: { access: 'admin' },
      schema: {
        summary: 'Revoke a certificate, with a reason (final)',
        tags,
        params: IdParamsSchema,
        body: RevokeCertificateSchema,
        response: { 200: CertificateSchema },
      },
    },
    async (request) =>
      revokeCertificate(database, actorOf(request), request.params.id, request.body.reason),
  );

  app.get(
    '/api/v1/public/certificates/:reference',
    {
      config: { access: 'public' },
      schema: {
        summary: 'Check a certificate reference',
        tags,
        params: ReferenceParamsSchema,
        response: { 200: CertificateVerificationSchema },
      },
    },
    async (request, reply) => {
      const limit = await consumeRateLimit(database.db, `verify:ip:${request.ip}`, VERIFY_LIMIT);
      if (!limit.allowed) {
        reply.header('retry-after', String(limit.retryAfterSeconds));
        throw new AppError(429, 'rate-limited', 'Too many checks. Wait a minute and try again.');
      }
      reply.header('cache-control', 'no-store');
      return verifyCertificate(database.db, request.params.reference);
    },
  );

  done();
};
