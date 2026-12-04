import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ProblemDetailsSchema } from '@elearning/contracts';
import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from './app.ts';
import { loadConfig, type AppConfig } from './config/env.ts';
import { createDatabase } from './db/client.ts';
import type { JobQueue } from './jobs/queue.ts';
import { AppError } from './lib/errors.ts';

/** The pool is lazy: nothing connects unless a test route queries the database. */
const unusedDatabase = createDatabase({
  url: 'postgres://unused@127.0.0.1:1/unused',
  poolMax: 1,
  applicationName: 'unit-test',
  logger: { error: () => undefined },
});
const noJobs: JobQueue = { send: () => Promise.resolve(), stop: () => Promise.resolve() };

function config(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({
    DATABASE_URL: 'postgres://unused@localhost/unused',
    LOG_LEVEL: 'silent',
    NODE_ENV: 'test',
    PUBLIC_ORIGIN: 'https://learn.example.test',
    AUTH_SECRET: 'unit-test-secret-unit-test-secret',
    STORAGE_ENDPOINT: 'http://127.0.0.1:9',
    STORAGE_BUCKET: 'unit-test',
    STORAGE_ACCESS_KEY_ID: 'unit',
    STORAGE_SECRET_ACCESS_KEY: 'unit',
    ...overrides,
  });
}

async function appWith(pingResult: boolean, overrides: Record<string, string> = {}) {
  return buildApp({
    config: config(overrides),
    database: {
      ...unusedDatabase,
      ping: () => Promise.resolve(pingResult),
      close: () => Promise.resolve(),
    },
    jobs: noJobs,
  });
}

describe('health endpoints', () => {
  it('reports liveness', async () => {
    const app = await appWith(true);
    const res = await app.inject({ method: 'GET', url: '/health/live' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    expect(res.headers['cache-control']).toBe('no-store');
    await app.close();
  });

  it('reports ready when the database answers', async () => {
    const app = await appWith(true);
    const res = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', checks: { database: 'ok' } });
    await app.close();
  });

  it('reports 503 without error detail when the database is down', async () => {
    const app = await appWith(false);
    const res = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'unavailable', checks: { database: 'unavailable' } });
    await app.close();
  });
});

describe('cross-cutting HTTP behaviour', () => {
  it('sets security headers including a strict CSP', async () => {
    const app = await appWith(true);
    const res = await app.inject({ method: 'GET', url: '/health/live' });
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    await app.close();
  });

  it('returns a request id on every response', async () => {
    const app = await appWith(true);
    const res = await app.inject({
      method: 'GET',
      url: '/health/live',
      headers: { 'x-request-id': 'upstream-id-123' },
    });
    expect(res.headers['x-request-id']).toBe('upstream-id-123');
    await app.close();
  });

  it('answers unknown routes with problem details', async () => {
    const app = await appWith(true);
    const res = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    const body = ProblemDetailsSchema.parse(res.json());
    expect(body.requestId).toBe(res.headers['x-request-id']);
    await app.close();
  });

  it('maps validation failures to field-level problem details', async () => {
    const app = await appWith(true);
    app.post(
      '/test/echo',
      { schema: { body: z.object({ name: z.string().min(1) }) } },
      (request) => request.body,
    );
    const res = await app.inject({ method: 'POST', url: '/test/echo', payload: { name: '' } });
    expect(res.statusCode).toBe(400);
    const body = ProblemDetailsSchema.parse(res.json());
    expect(body.type).toBe('urn:elearning:problem:validation-failed');
    expect(body.errors?.[0]?.path).toBe('/name');
    await app.close();
  });

  it('rejects malformed JSON as a client error', async () => {
    const app = await appWith(true);
    app.post('/test/echo', (request) => request.body);
    const res = await app.inject({
      method: 'POST',
      url: '/test/echo',
      headers: { 'content-type': 'application/json' },
      payload: '{"name":',
    });
    expect(res.statusCode).toBe(400);
    expect(ProblemDetailsSchema.parse(res.json()).title).toBe('Bad Request');
    await app.close();
  });

  it('returns user-safe AppError messages', async () => {
    const app = await appWith(true);
    app.get('/test/conflict', () => {
      throw new AppError(409, 'duplicate-enrolment', 'The learner is already enrolled.');
    });
    const res = await app.inject({ method: 'GET', url: '/test/conflict' });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      type: 'urn:elearning:problem:duplicate-enrolment',
      detail: 'The learner is already enrolled.',
    });
    await app.close();
  });

  it('hides internal error detail on unexpected failures', async () => {
    const app = await appWith(true);
    app.get('/test/boom', () => {
      throw new Error('relation "users" does not exist at db-host-internal');
    });
    const res = await app.inject({ method: 'GET', url: '/test/boom' });
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('db-host-internal');
    expect(res.body).not.toContain('relation');
    expect(res.json()).toMatchObject({ status: 500, title: 'Something went wrong' });
    await app.close();
  });
});

describe('OpenAPI document', () => {
  it('is generated from route schemas outside production', async () => {
    const app = await appWith(true);
    const res = await app.inject({ method: 'GET', url: '/api/docs/openapi.json' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ openapi: '3.1.0', paths: { '/health/ready': {} } });
    await app.close();
  });

  it('is not exposed in production', async () => {
    const app = await appWith(true, { NODE_ENV: 'production' });
    const res = await app.inject({ method: 'GET', url: '/api/docs/openapi.json' });
    expect(res.statusCode).toBe(404);
    await app.close();
  });
});

describe('same-origin web app serving', () => {
  const webDist = mkdtempSync(path.join(tmpdir(), 'web-dist-'));
  mkdirSync(path.join(webDist, 'assets'));
  writeFileSync(path.join(webDist, 'index.html'), '<!doctype html><title>app</title>');
  writeFileSync(path.join(webDist, 'assets', 'index-abc123.js'), 'console.log(1)');
  afterAll(() => {
    rmSync(webDist, { recursive: true, force: true });
  });

  it('serves hashed assets with long-lived caching', async () => {
    const app = await appWith(true, { WEB_DIST_DIR: webDist });
    const res = await app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    await app.close();
  });

  it('serves the app shell for client-side routes', async () => {
    const app = await appWith(true, { WEB_DIST_DIR: webDist });
    const res = await app.inject({
      method: 'GET',
      url: '/admin/courses',
      headers: { accept: 'text/html' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<title>app</title>');
    expect(res.headers['cache-control']).toBe('no-cache');
    await app.close();
  });

  it('never answers API paths with the app shell', async () => {
    const app = await appWith(true, { WEB_DIST_DIR: webDist });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/unknown',
      headers: { accept: 'text/html' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    await app.close();
  });

  it('does not allow path traversal outside the web root', async () => {
    const app = await appWith(true, { WEB_DIST_DIR: webDist });
    const res = await app.inject({ method: 'GET', url: '/../../package.json' });
    expect(res.body).not.toContain('"workspaces"');
    await app.close();
  });
});
