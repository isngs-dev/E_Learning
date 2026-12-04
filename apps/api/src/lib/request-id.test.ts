import { describe, expect, it } from 'vitest';
import { generateRequestId } from './request-id.ts';

const requestWith = (value?: string) => ({
  headers: value === undefined ? {} : { 'x-request-id': value },
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('generateRequestId', () => {
  it('reuses a safe upstream request id', () => {
    expect(generateRequestId(requestWith('render-abc123-XYZ'))).toBe('render-abc123-XYZ');
  });

  it.each([
    ['too short', 'abc'],
    ['log injection', 'abcdefgh\ninjected'],
    ['too long', 'a'.repeat(129)],
    ['unsafe characters', '<script>alert(1)</script>'],
  ])('replaces an unsafe id (%s)', (_label, value) => {
    expect(generateRequestId(requestWith(value))).toMatch(UUID);
  });

  it('generates an id when none is supplied', () => {
    expect(generateRequestId(requestWith())).toMatch(UUID);
  });
});
