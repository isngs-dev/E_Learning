import { Writable } from 'node:stream';
import { pino } from 'pino';
import { expect, it } from 'vitest';
import { loggerOptions } from './logger.ts';

it('keeps credentials, cookies and two-step set-up secrets out of the logs', () => {
  let out = '';
  const sink = new Writable({
    write(chunk: Buffer, _encoding, done) {
      out += chunk.toString();
      done();
    },
  });
  pino(loggerOptions('info', 'test'), sink).info(
    {
      req: { headers: { cookie: 'el.session=abc', authorization: 'Bearer abc' } },
      body: { currentPassword: 'pw-1', newPassword: 'pw-2', token: 'tkn-value' },
      setup: { totpUri: 'otpauth://totp/x?secret=KEY', recoveryCodes: ['abcde-fghij'] },
    },
    'request',
  );
  expect(out).toContain('[REDACTED]');
  for (const secret of ['abc', 'pw-1', 'pw-2', 'tkn-value', 'otpauth', 'abcde-fghij']) {
    expect(out).not.toContain(secret);
  }
});
