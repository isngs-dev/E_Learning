// Verifies WCAG 2.2 AA contrast for every token pair the UI uses.
// Reads the real token file so the check cannot drift from the shipped CSS.
import { readFileSync } from 'node:fs';

const css = readFileSync(
  new URL('../../apps/web/src/design-system/tokens.css', import.meta.url),
  'utf8',
);
const tokens = Object.fromEntries(
  [...css.matchAll(/--((?:color|cover)-[a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [
    m[1].replace(/^color-/, ''),
    m[2],
  ]),
);

const TEXT = 4.5; // normal text
const NON_TEXT = 3; // control boundaries, focus indicators, icons

/** [foreground, background, minimum ratio] */
const PAIRS = [
  ['text-primary', 'canvas', TEXT],
  ['text-primary', 'surface', TEXT],
  ['text-secondary', 'canvas', TEXT],
  ['text-secondary', 'surface', TEXT],
  ['text-secondary', 'surface-subtle', TEXT],
  ['text-muted', 'canvas', TEXT],
  ['text-muted', 'surface', TEXT],
  ['text-muted', 'surface-subtle', TEXT],
  ['on-brand', 'brand', TEXT],
  ['on-brand', 'brand-hover', TEXT],
  ['brand', 'surface', TEXT],
  ['brand', 'canvas', TEXT],
  ['brand', 'brand-subtle', TEXT],
  ['brand-hover', 'surface', TEXT],
  ['border-strong', 'surface', NON_TEXT],
  ['border-strong', 'canvas', NON_TEXT],
  ['focus', 'surface', NON_TEXT],
  ['focus', 'canvas', NON_TEXT],
  ['success', 'success-subtle', TEXT],
  ['warning', 'warning-subtle', TEXT],
  ['danger', 'danger-subtle', TEXT],
  ['info', 'info-subtle', TEXT],
  ['success', 'surface', TEXT],
  ['warning', 'surface', TEXT],
  ['danger', 'surface', TEXT],
  ['info', 'surface', TEXT],
  ['on-brand', 'danger', TEXT],
  ['on-brand', 'danger-hover', TEXT],
  ['text-primary', 'surface-subtle', TEXT],
  ['text-primary', 'brand-subtle', TEXT],
  ['text-primary', 'success-subtle', TEXT],
  ['text-primary', 'warning-subtle', TEXT],
  ['text-primary', 'danger-subtle', TEXT],
  ['text-primary', 'info-subtle', TEXT],
  ['text-secondary', 'brand-subtle', TEXT],
  ['brand-hover', 'brand-subtle', TEXT],
  // Ink: Admin sidebar, course header, sign-in column
  ['on-ink', 'ink', TEXT],
  ['on-ink-muted', 'ink', TEXT],
  ['ink-accent', 'ink', TEXT],
  ['on-ink', 'ink-raised', TEXT],
  ['on-ink-muted', 'ink-raised', TEXT],
  ['ink-accent', 'ink-raised', TEXT],
  ['ink', 'ink-accent', TEXT],
  // Charts: marks against the card and against the empty track
  ['chart-pre', 'surface', NON_TEXT],
  ['chart-post', 'surface', NON_TEXT],
  ['chart-3', 'surface', NON_TEXT],
  ['chart-pre', 'chart-track', NON_TEXT],
  ['chart-post', 'chart-track', NON_TEXT],
  ['danger', 'chart-track', NON_TEXT],
  ['border-strong', 'chart-track', NON_TEXT],
  // Course covers carry the course code in white
  ['on-ink', 'cover-1', TEXT],
  ['on-ink', 'cover-2', TEXT],
  ['on-ink', 'cover-3', TEXT],
  ['on-ink', 'cover-4', TEXT],
  ['on-ink', 'cover-5', TEXT],
  ['on-ink', 'cover-6', TEXT],
];

function luminance(hex) {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

let failures = 0;
for (const [fg, bg, min] of PAIRS) {
  if (!tokens[fg] || !tokens[bg]) {
    console.error(`MISSING  --color-${fg} or --color-${bg}`);
    failures++;
    continue;
  }
  const r = ratio(tokens[fg], tokens[bg]);
  const ok = r >= min;
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${fg.padEnd(15)} on ${bg.padEnd(15)} ${r.toFixed(2)} (min ${min})`,
  );
}

if (failures > 0) {
  console.error(`\n${failures} contrast check(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${PAIRS.length} token pairs meet WCAG 2.2 AA.`);
