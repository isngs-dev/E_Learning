import type { FastifyInstance } from 'fastify';
import { sendProblem } from './errors.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated, same-origin APIs (ADR 0004): every
 * state-changing API request must come from the app's own origin. Browsers always
 * send Origin on such requests; Sec-Fetch-Site is accepted when Origin is absent.
 * The text/plain parser is removed so only JSON bodies are accepted.
 */
export function registerCsrfProtection(app: FastifyInstance, publicOrigin: string): void {
  app.removeContentTypeParser('text/plain');
  app.addHook('onRequest', async (request, reply) => {
    if (SAFE_METHODS.has(request.method) || !request.url.startsWith('/api/')) return;
    const origin = request.headers.origin;
    const fetchSite = request.headers['sec-fetch-site'];
    if (origin === publicOrigin) return;
    if (origin === undefined && fetchSite === 'same-origin') return;
    request.log.warn({ origin, fetchSite }, 'cross-site request blocked');
    return sendProblem(reply, {
      type: 'urn:elearning:problem:cross-site-request',
      title: 'Forbidden',
      status: 403,
      detail: 'This request did not come from the application.',
      requestId: request.id,
    });
  });
}
