import { describe, expect, it } from 'vitest';
import { checkSignature } from './file-signature.ts';
import { contentDisposition } from './delivery.ts';
import { exe, makeZip, mp4, pdf, webm } from '../../../test/files.ts';

const reader = (file: Buffer) => (start: number, end: number) =>
  Promise.resolve(file.subarray(start, end + 1));
const check = (ext: Parameters<typeof checkSignature>[0], file: Buffer) =>
  checkSignature(ext, file.length, reader(file));

describe('file signature check', () => {
  it.each([
    ['pdf', pdf],
    ['mp4', mp4],
    ['webm', webm],
    ['docx', makeZip(['[Content_Types].xml', '_rels/.rels', 'word/document.xml'])],
    ['pptx', makeZip(['[Content_Types].xml', 'ppt/presentation.xml'])],
    ['xlsx', makeZip(['[Content_Types].xml', 'xl/workbook.xml'])],
  ] as const)('accepts a real .%s', async (ext, file) => {
    await expect(check(ext, file)).resolves.toEqual({ ok: true });
  });

  it.each([
    ['pdf', exe],
    ['mp4', pdf],
    ['webm', mp4],
    ['docx', pdf],
    ['docx', makeZip(['[Content_Types].xml', 'xl/workbook.xml'])],
    ['xlsx', makeZip(['xl/workbook.xml'])],
    ['pptx', Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100)])],
  ] as const)('rejects a .%s whose content does not match', async (ext, file) => {
    await expect(check(ext, file)).resolves.toMatchObject({ ok: false });
  });

  it('rejects Office files that contain macros', async () => {
    const file = makeZip(['[Content_Types].xml', 'word/document.xml', 'word/vbaProject.bin']);
    await expect(check('docx', file)).resolves.toEqual({
      ok: false,
      reason: 'Files containing macros are not allowed.',
    });
  });
});

describe('content disposition', () => {
  it('keeps a safe ASCII fallback and the full UTF-8 name', () => {
    expect(contentDisposition('inline', 'Week 1 – Intro.pdf')).toBe(
      `inline; filename="Week 1 _ Intro.pdf"; filename*=UTF-8''Week%201%20%E2%80%93%20Intro.pdf`,
    );
  });

  it('cannot break out of the header value', () => {
    const value = contentDisposition('attachment', 'a"; filename=evil.exe\r\nX: y.docx');
    expect(value).not.toMatch(/[\r\n]/);
    expect(value.split('"').length).toBe(3);
    expect(value).toContain("filename*=UTF-8''a%22%3B%20filename%3Devil.exe%0D%0AX%3A%20y.docx");
  });
});
