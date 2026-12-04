import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

/** Paths owned by the API; never answered with the web app's index.html. */
const API_PREFIXES = ['/api/', '/health/'];

/**
 * Serves the built single-page app from the same origin as the API.
 * Hashed assets are cached for a year; index.html is always revalidated.
 */
export async function registerStaticWeb(app: FastifyInstance, root: string): Promise<void> {
  await app.register(fastifyStatic, {
    root: path.resolve(root),
    wildcard: false,
    index: false,
    setHeaders(reply, filePath) {
      const immutable = filePath.split(path.sep).includes('assets');
      reply.header('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
}

export function shouldServeAppShell(request: FastifyRequest): boolean {
  if (request.method !== 'GET') return false;
  if (API_PREFIXES.some((prefix) => request.url.startsWith(prefix))) return false;
  return request.headers.accept?.includes('text/html') ?? false;
}

export function sendAppShell(reply: FastifyReply): FastifyReply {
  return reply.header('cache-control', 'no-cache').sendFile('index.html');
}
