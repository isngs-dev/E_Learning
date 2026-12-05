import { describe, expect, it } from 'vitest';
import { renderCertificate, runs } from './pdf.ts';

describe('certificate PDF', () => {
  it('splits text into runs a font subset can draw', () => {
    expect(runs('Zoë O’Brien')).toEqual([{ subset: 'latin', text: 'Zoë O’Brien' }]);
    expect(runs('Łukasz Анна')).toEqual([
      { subset: 'latin-ext', text: 'Ł' },
      { subset: 'latin', text: 'ukasz ' },
      { subset: 'cyrillic', text: 'Анна' },
    ]);
  });

  it('renders one A4 landscape page for names in several scripts', async () => {
    const pdf = await renderCertificate({
      reference: 'EL-7K3P-9QXM-2D4R',
      learnerName: 'Łukasz Żółć Ελένη Анна Nguyễn',
      courseTitle:
        'A course title long enough to need shrinking to fit on a single line of the page',
      issuedAt: new Date('2026-12-05T10:00:00Z'),
      issuer: undefined,
      verifyUrl: 'https://learning.example.com/verify/EL-7K3P-9QXM-2D4R',
    });
    const text = pdf.toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(text).toContain('/MediaBox [0 0 841.89 595.28]');
    expect(text).toContain('EL-7K3P-9QXM-2D4R');
  }, 20_000);
});
