import { describe, expect, it } from 'vitest';
import { connectionOptions } from './tls.ts';

const PEM = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----';

describe('connectionOptions', () => {
  it('leaves the URL alone without a CA certificate', () => {
    const url = 'postgres://u:p@db:5432/app?sslmode=require';
    expect(connectionOptions(url, undefined)).toEqual({ connectionString: url });
    expect(connectionOptions(url, '  ')).toEqual({ connectionString: url });
  });

  it('verifies against the CA and drops ssl parameters that would override it', () => {
    const options = connectionOptions(
      'postgresql://doadmin:p%40ss@db.example.com:25060/app?sslmode=require&application_name=x&uselibpqcompat=true',
      PEM,
    );
    expect(options).toEqual({
      connectionString: 'postgresql://doadmin:p%40ss@db.example.com:25060/app?application_name=x',
      ssl: { ca: PEM, rejectUnauthorized: true },
    });
  });

  it('accepts a PEM stored on one line with literal \\n', () => {
    const oneLine = PEM.replaceAll('\n', '\\n');
    expect(connectionOptions('postgres://u:p@db/app', oneLine).ssl?.ca).toBe(PEM);
  });
});
