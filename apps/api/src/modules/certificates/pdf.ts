import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';

export interface CertificateContent {
  reference: string;
  learnerName: string;
  courseTitle: string;
  issuedAt: Date;
  /** Organisation line (D-24); left off when not configured. */
  issuer: string | undefined;
  verifyUrl: string;
}

const require = createRequire(import.meta.url);
const font = (subset: string, weight: 400 | 600) =>
  readFileSync(
    require.resolve(
      `@fontsource/ibm-plex-sans/files/ibm-plex-sans-${subset}-${String(weight)}-normal.woff`,
    ),
  );

/** The subsets of IBM Plex Sans, with the code points each covers (from the package's metadata). */
const SUBSETS = Object.entries(
  JSON.parse(
    readFileSync(require.resolve('@fontsource/ibm-plex-sans/unicode.json'), 'utf8'),
  ) as Record<string, string>,
).map(([subset, ranges]) => ({
  subset,
  ranges: ranges.split(',').map((r) => {
    const [from = '', to = from] = r.replace('U+', '').split('-');
    return [parseInt(from, 16), parseInt(to, 16)] as const;
  }),
}));
// Latin first, so ordinary text never switches font.
SUBSETS.sort((a, b) => Number(b.subset === 'latin') - Number(a.subset === 'latin'));

let fonts: Map<string, Buffer> | undefined;
/** Font files are read once, on the first certificate. */
function loadFonts() {
  fonts ??= new Map(
    SUBSETS.flatMap(({ subset }) =>
      ([400, 600] as const).map((w) => [`${subset}-${String(w)}`, font(subset, w)] as const),
    ),
  );
  return fonts;
}

const subsetOf = (codePoint: number) =>
  SUBSETS.find((s) => s.ranges.some(([from, to]) => codePoint >= from && codePoint <= to))
    ?.subset ?? 'latin';

/** Splits text into runs that one font subset can draw. */
// ponytail: scripts outside these subsets (e.g. CJK, Arabic) draw as boxes; embed a wider font if learners need them.
export function runs(text: string): { subset: string; text: string }[] {
  const out: { subset: string; text: string }[] = [];
  for (const char of text) {
    const subset = subsetOf(char.codePointAt(0) ?? 0);
    const last = out.at(-1);
    if (last?.subset === subset) last.text += char;
    else out.push({ subset, text: char });
  }
  return out;
}

/** fontkit honours `false` here; ligatures would turn "fi" into one glyph that PDF text search and screen readers miss. */
const NO_LIGATURES = { liga: false, clig: false } as unknown as PDFKit.Mixins.OpenTypeFeatures[];

const INK = '#1b1a17';
const MUTED = '#66625a';
const RULE = '#857f73';

/** One centred line, shrunk to fit the width, with each run in the subset that has its glyphs. */
function centred(
  doc: PDFKit.PDFDocument,
  text: string,
  y: number,
  options: { size: number; weight: 400 | 600; color: string },
) {
  const parts = runs(text);
  const maxWidth = doc.page.width - 160;
  const widthAt = (size: number) =>
    parts.reduce(
      (sum, p) =>
        sum +
        doc
          .font(`${p.subset}-${String(options.weight)}`)
          .fontSize(size)
          .widthOfString(p.text, { features: NO_LIGATURES }),
      0,
    );
  let size = options.size;
  while (size > 10 && widthAt(size) > maxWidth) size -= 1;
  let x = (doc.page.width - widthAt(size)) / 2;
  doc.fillColor(options.color);
  for (const p of parts) {
    doc.font(`${p.subset}-${String(options.weight)}`).fontSize(size);
    doc.text(p.text, x, y, { lineBreak: false, features: NO_LIGATURES });
    x += doc.widthOfString(p.text, { features: NO_LIGATURES });
  }
}

/** The certificate as an A4 landscape PDF. Same input, same layout; nothing is stored. */
export function renderCertificate(content: CertificateContent): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 0,
    info: {
      Title: `Certificate ${content.reference}`,
      Subject: content.courseTitle,
      CreationDate: content.issuedAt,
    },
  });
  for (const [name, data] of loadFonts()) doc.registerFont(name, data);
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', reject);
  });

  const { width, height } = doc.page;
  doc
    .lineWidth(1)
    .strokeColor(RULE)
    .rect(36, 36, width - 72, height - 72)
    .stroke();
  doc
    .lineWidth(0.5)
    .rect(44, 44, width - 88, height - 88)
    .stroke();

  if (content.issuer !== undefined) {
    centred(doc, content.issuer, 92, { size: 14, weight: 600, color: MUTED });
  }
  centred(doc, 'Certificate of completion', 140, { size: 34, weight: 600, color: INK });
  centred(doc, 'This certifies that', 215, { size: 14, weight: 400, color: MUTED });
  centred(doc, content.learnerName, 245, { size: 30, weight: 600, color: INK });
  doc
    .moveTo(width / 2 - 180, 292)
    .lineTo(width / 2 + 180, 292)
    .lineWidth(0.5)
    .strokeColor(RULE)
    .stroke();
  centred(doc, 'has completed the course', 312, { size: 14, weight: 400, color: MUTED });
  centred(doc, content.courseTitle, 342, { size: 22, weight: 600, color: INK });

  const issued = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(content.issuedAt);
  centred(doc, `Issued ${issued}`, 420, { size: 12, weight: 400, color: INK });
  centred(doc, `Certificate reference ${content.reference}`, 470, {
    size: 11,
    weight: 600,
    color: INK,
  });
  centred(doc, `Check it at ${content.verifyUrl}`, 490, { size: 10, weight: 400, color: MUTED });

  doc.end();
  return finished;
}
