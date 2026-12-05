import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, loadWorkerConfig } from './env.ts';

const valid = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/db',
  PUBLIC_ORIGIN: 'http://localhost:5173/some/path',
  AUTH_SECRET: 'x'.repeat(32),
  STORAGE_ENDPOINT: 'http://127.0.0.1:9',
  STORAGE_BUCKET: 'unit-test',
  STORAGE_ACCESS_KEY_ID: 'unit',
  STORAGE_SECRET_ACCESS_KEY: 'unit',
};

describe('loadConfig', () => {
  it('applies safe defaults', () => {
    const config = loadConfig(valid);
    expect(config).toMatchObject({
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      PORT: 3000,
      LOG_LEVEL: 'info',
      DATABASE_POOL_MAX: 10,
      WEB_CONCURRENCY: 1,
      TRUST_PROXY: false,
    });
    expect(config.WEB_DIST_DIR).toBeUndefined();
  });

  it('coerces numeric and boolean values', () => {
    const config = loadConfig({ ...valid, PORT: '8080', TRUST_PROXY: 'true' });
    expect(config.PORT).toBe(8080);
    expect(config.TRUST_PROXY).toBe(true);
  });

  it('normalises the public origin', () => {
    expect(loadConfig(valid).PUBLIC_ORIGIN).toBe('http://localhost:5173');
  });

  it('requires https for storage in production, except on loopback', () => {
    const prod = { ...valid, NODE_ENV: 'production' };
    expect(() => loadConfig({ ...prod, STORAGE_ENDPOINT: 'http://fra1.example.com' })).toThrow(
      /STORAGE_ENDPOINT/,
    );
    expect(
      loadConfig({ ...prod, STORAGE_ENDPOINT: 'https://fra1.example.com/x' }).STORAGE_ENDPOINT,
    ).toBe('https://fra1.example.com');
    expect(loadConfig(prod).STORAGE_ENDPOINT).toBe('http://127.0.0.1:9');
  });

  it('requires https for the public origin in production', () => {
    expect(() =>
      loadConfig({ ...valid, NODE_ENV: 'production', PUBLIC_ORIGIN: 'http://learn.example.com' }),
    ).toThrow(/PUBLIC_ORIGIN/);
    // Loopback only: nothing outside this machine can reach it.
    expect(loadConfig({ ...valid, NODE_ENV: 'production' }).PUBLIC_ORIGIN).toBe(
      'http://localhost:5173',
    );
    expect(
      loadConfig({ ...valid, NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://learn.example.com' })
        .PUBLIC_ORIGIN,
    ).toBe('https://learn.example.com');
  });

  it('requires Admin two-factor sign-in by default and always in production (D-35)', () => {
    expect(loadConfig(valid).ADMIN_MFA_REQUIRED).toBe(true);
    expect(loadConfig({ ...valid, ADMIN_MFA_REQUIRED: 'false' }).ADMIN_MFA_REQUIRED).toBe(false);
    expect(() =>
      loadConfig({ ...valid, NODE_ENV: 'production', ADMIN_MFA_REQUIRED: 'false' }),
    ).toThrow(/ADMIN_MFA_REQUIRED/);
  });

  it('rejects a short auth secret', () => {
    expect(() => loadConfig({ ...valid, AUTH_SECRET: 'short' })).toThrow(/AUTH_SECRET/);
  });

  it('fails fast when the database URL is missing', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
  });

  it('rejects a non-postgres database URL', () => {
    expect(() => loadConfig({ ...valid, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('rejects ambiguous boolean values', () => {
    expect(() => loadConfig({ ...valid, TRUST_PROXY: 'yes' })).toThrow(/TRUST_PROXY/);
  });

  it('never echoes configuration values in errors', () => {
    const secret = 'super-secret-password';
    let message = '';
    try {
      loadConfig({ ...valid, DATABASE_URL: `mysql://u:${secret}@h/db` });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain(secret);
  });
});

describe('loadWorkerConfig', () => {
  it('requires malware scanning in production, except on loopback (D-37)', () => {
    const worker = {
      ...valid,
      SMTP_HOST: 'localhost',
      SMTP_PORT: '1025',
      EMAIL_FROM: 'Learning <no-reply@example.com>',
    };
    const prod = {
      ...worker,
      NODE_ENV: 'production',
      PUBLIC_ORIGIN: 'https://learn.example.com',
      STORAGE_ENDPOINT: 'https://fra1.example.com',
    };
    expect(loadWorkerConfig(worker).MALWARE_SCAN).toBe('off');
    expect(() => loadWorkerConfig(prod)).toThrow(/MALWARE_SCAN/);
    expect(loadWorkerConfig({ ...prod, MALWARE_SCAN: 'clamav' })).toMatchObject({
      MALWARE_SCAN: 'clamav',
      CLAMAV_HOST: '127.0.0.1',
      CLAMAV_PORT: 3310,
    });
    expect(loadWorkerConfig({ ...prod, PUBLIC_ORIGIN: 'http://127.0.0.1:3100' }).MALWARE_SCAN).toBe(
      'off',
    );
  });

  it('requires SMTP settings', () => {
    expect(() => loadWorkerConfig(valid)).toThrow(/SMTP_HOST/);
    const config = loadWorkerConfig({
      ...valid,
      SMTP_HOST: 'localhost',
      SMTP_PORT: '1025',
      EMAIL_FROM: 'Learning <no-reply@example.com>',
    });
    expect(config).toMatchObject({ SMTP_PORT: 1025, SMTP_SECURE: false });
  });
});
