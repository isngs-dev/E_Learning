import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { pino } from 'pino';
import { loggerOptions } from '../lib/logger.ts';
import { ITI_COURSES, type ItiCourse, videoImportKey } from './iti-courses.ts';

/**
 * Records one short silent walkthrough video (WebM) per ITI lesson with Playwright's
 * Chromium, then, with --bucket and --endpoint, uploads them to the bucket's
 * `imports/iti-videos/` folder. seed-iti-courses then attaches each one to its lesson
 * through the normal quarantine and scan path. Run it on a machine with Playwright's
 * browsers installed (the hosted image has none). Storage credentials come from the
 * standard AWS sources, e.g. AWS_PROFILE; nothing is printed.
 *
 *   npm run courses:record-iti-videos -w @elearning/api -- \
 *     --bucket elearning --endpoint https://fra1.digitaloceanspaces.com [--course ELE-101]
 */

const INTRO_SECONDS = 6;
const POINT_SECONDS = 8;
const SAFETY_SECONDS = 7;
const RECAP_SECONDS = 8;
const RECORDING_CONCURRENCY = 6;
const logger = pino(loggerOptions('info', 'record-iti-videos'));

const require = createRequire(import.meta.url);
const fontFace = async (weight: 400 | 600) => {
  const file = require.resolve(
    `@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-${String(weight)}-normal.woff`,
  );
  const data = (await readFile(file)).toString('base64');
  return `@font-face { font-family: Plex; font-weight: ${String(weight)}; src: url(data:font/woff;base64,${data}); }`;
};

function escape(text: string): string {
  return text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Intro, one slide per key point, the course's safety reminder, then a recap. */
function lessonHtml(course: ItiCourse, m: number, l: number, fonts: string) {
  const [moduleTitle, , lessons] = course.modules[m] ?? ['', '', []];
  const [title, description, points] = lessons[l] ?? ['', '', []];
  const slides: [seconds: number, html: string][] = [
    [
      INTRO_SECONDS,
      `<div class="eyebrow">Lesson ${m + 1}.${l + 1}</div><h1>${escape(title)}</h1><p class="lead">${escape(description)}</p>`,
    ],
    ...points.map((point, i): [number, string] => [
      POINT_SECONDS,
      `<div class="eyebrow">Key point ${i + 1} of ${points.length}</div><div class="point"><span class="n">${i + 1}</span><p>${escape(point)}</p></div>`,
    ]),
    [
      SAFETY_SECONDS,
      `<div class="eyebrow warn">Safety first</div><p class="safety">${escape(course.safety)}</p>`,
    ],
    [
      RECAP_SECONDS,
      `<div class="eyebrow">Recap</div><ol>${points.map((p) => `<li>${escape(p)}</li>`).join('')}</ol><p class="note">The lesson notes (PDF) have the same content.</p>`,
    ],
  ];
  const total = slides.reduce((sum, [s]) => sum + s, 0);
  let start = 0;
  const body = slides
    .map(([seconds, html], i) => {
      const last = i === slides.length - 1;
      const style = `animation: ${last ? 'enter' : 'show'} ${String(seconds)}s ${String(start)}s both`;
      start += seconds;
      return `<section style="${style}">${html}</section>`;
    })
    .join('');
  const html = `<!doctype html><html><head><style>
  ${fonts}
  * { box-sizing: border-box; margin: 0; }
  body { width: 1280px; height: 720px; overflow: hidden; background: #13221f; color: #fff;
    font-family: Plex, sans-serif; position: relative; }
  header { position: absolute; inset: 0 0 auto; display: flex; justify-content: space-between;
    padding: 32px 64px; color: #a9bdb7; font-size: 20px; border-bottom: 1px solid #2a3d39; }
  header b { color: #fff; font-weight: 600; }
  section { position: absolute; inset: 96px 64px 64px; display: grid; align-content: center;
    gap: 28px; opacity: 0; }
  .eyebrow { color: #7fd1bf; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; font-size: 20px; }
  .warn { color: #f2b84b; }
  h1 { font-size: 64px; line-height: 1.1; font-weight: 600; letter-spacing: -.01em; max-width: 22ch; }
  .lead { color: #c4d3cf; font-size: 30px; max-width: 40ch; }
  .point { display: grid; grid-template-columns: 96px 1fr; gap: 32px; align-items: start; }
  .n { display: grid; place-items: center; width: 96px; height: 96px; border-radius: 50%;
    background: #1f6f62; font-size: 48px; font-weight: 600; }
  .point p { font-size: 44px; line-height: 1.3; max-width: 30ch; }
  .safety { font-size: 40px; line-height: 1.35; max-width: 34ch; border-left: 8px solid #f2b84b; padding-left: 32px; }
  ol { display: grid; gap: 14px; padding-left: 1.4em; font-size: 26px; line-height: 1.35; color: #e4ecea; max-width: 56ch; }
  .note { color: #a9bdb7; font-size: 20px; }
  .bar { position: absolute; left: 0; bottom: 0; height: 8px; width: 100%; background: #7fd1bf;
    transform-origin: left; animation: grow ${String(total)}s linear both; }
  @keyframes show { 0% { opacity: 0; transform: translateY(16px); } 8%, 94% { opacity: 1; transform: none; } 100% { opacity: 0; } }
  @keyframes enter { 0% { opacity: 0; transform: translateY(16px); } 8%, 100% { opacity: 1; transform: none; } }
  @keyframes grow { from { transform: scaleX(0); } }
</style></head><body>
  <header><span><b>${escape(course.code)}</b> · ${escape(course.title)}</span><span>Module ${m + 1}: ${escape(moduleTitle)}</span></header>
  ${body}
  <div class="bar"></div>
</body></html>`;
  return { html, seconds: total };
}

const { values } = parseArgs({
  options: {
    course: { type: 'string' },
    out: { type: 'string', default: join(tmpdir(), 'elearning-iti-videos') },
    bucket: { type: 'string' },
    endpoint: { type: 'string' },
  },
});
const selected = ITI_COURSES.filter((c) => values.course === undefined || c.code === values.course);
if (selected.length === 0) throw new Error(`no ITI course ${values.course ?? ''}`);

const fonts = (await fontFace(400)) + (await fontFace(600));
const jobs = selected.flatMap((course) =>
  course.modules.flatMap(([, , lessons], m) => lessons.map((_, l) => ({ course, m, l }))),
);
const { chromium } = await import('playwright');
const browser = await chromium.launch();
const recorded: { key: string; path: string }[] = [];
try {
  let next = 0;
  const worker = async () => {
    for (let job = jobs[next++]; job !== undefined; job = jobs[next++]) {
      const { course, m, l } = job;
      const dir = join(values.out, course.code, `${m + 1}-${l + 1}`);
      await mkdir(dir, { recursive: true });
      const context = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: { dir, size: { width: 1280, height: 720 } },
      });
      const page = await context.newPage();
      const { html, seconds } = lessonHtml(course, m, l, fonts);
      await page.setContent(html);
      await page.waitForTimeout(seconds * 1000 + 500);
      const video = page.video();
      await context.close();
      if (video === null) throw new Error('no video recorded');
      recorded.push({ key: videoImportKey(course.code, m, l), path: await video.path() });
      logger.info({ code: course.code, lesson: `${String(m + 1)}.${String(l + 1)}` }, 'recorded');
    }
  };
  await Promise.all(Array.from({ length: RECORDING_CONCURRENCY }, worker));
} finally {
  await browser.close();
}

if (values.bucket === undefined || values.endpoint === undefined) {
  logger.info({ count: recorded.length, dir: values.out }, 'saved; not uploaded');
} else {
  const client = new S3Client({
    endpoint: values.endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  for (const { key, path } of recorded) {
    await client.send(
      new PutObjectCommand({
        Bucket: values.bucket,
        Key: `imports/${key}`,
        Body: await readFile(path),
        ContentType: 'video/webm',
      }),
    );
  }
  logger.info({ count: recorded.length }, 'uploaded to the imports area');
}
