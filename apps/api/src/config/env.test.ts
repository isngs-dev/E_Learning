import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './env.ts';

const valid = { DATABASE_URL: 'postgres://user:pass@localhost:5432/db' };

describe('loadConfig', () => {
  it('applies safe defaults', () => {
    const config = loadConfig(valid);
    expect(config).toMatchObject({
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      PORT: 3000,
      LOG_LEVEL: 'info',
      DATABASE_POOL_MAX: 10,
      TRUST_PROXY: false,
    });
    expect(config.WEB_DIST_DIR).toBeUndefined();
  });

  it('coerces numeric and boolean values', () => {
    const config = loadConfig({ ...valid, PORT: '8080', TRUST_PROXY: 'true' });
    expect(config.PORT).toBe(8080);
    expect(config.TRUST_PROXY).toBe(true);
  });

  it('fails fast when the database URL is missing', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
  });

  it('rejects a non-postgres database URL', () => {
    expect(() => loadConfig({ DATABASE_URL: 'mysql://localhost/db' })).toThrow(/DATABASE_URL/);
  });

  it('rejects ambiguous boolean values', () => {
    expect(() => loadConfig({ ...valid, TRUST_PROXY: 'yes' })).toThrow(/TRUST_PROXY/);
  });

  it('never echoes configuration values in errors', () => {
    const secret = 'super-secret-password';
    let message = '';
    try {
      loadConfig({ DATABASE_URL: `mysql://u:${secret}@h/db` });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain(secret);
  });
});
