// Load test (S9.3, D-22): concurrent virtual users against the production build.
//
//   npm run build
//   (cd apps/web && npm run test:e2e)   # leaves realistic courses in the test database
//   node infra/scripts/load-test.mjs [--users 200] [--admins 10] [--seconds 120]
//
// Starts the API on 127.0.0.1:3200 against TEST_DATABASE_URL (never the dev database),
// adds load-test Learners enrolled on the published courses already there, signs everyone
// in, then runs each virtual user in a loop of requests with a pause between them
// (--think, mean seconds; default 1 s, a stress pattern: real users pause far longer).
// Prints p50/p95/p99 and error rate per request type. Local numbers only: no capacity claim.
// At the end its Learners are withdrawn and deactivated, so repeated runs stay comparable.
// WEB_CONCURRENCY in the environment sets the number of API processes.
import { spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
if (existsSync(`${root}.env`)) process.loadEnvFile(`${root}.env`);
const require = createRequire(`${root}apps/api/package.json`);
const pg = require('pg');
const { hash } = require('@node-rs/argon2');

const { values } = parseArgs({
  options: {
    users: { type: 'string', default: '200' },
    admins: { type: 'string', default: '10' },
    seconds: { type: 'string', default: '120' },
    // Mean pause between requests per user, in seconds (uniform from 0.5x to 1.5x).
    think: { type: 'string', default: '1' },
  },
});
const USERS = Number(values.users);
const ADMINS = Number(values.admins);
const SECONDS = Number(values.seconds);
const THINK_MS = Number(values.think) * 1000;
const PORT = 3200;
const BASE = `http://127.0.0.1:${PORT}`;
const env = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set (see .env.example)`);
  return value;
};

// ---- server -------------------------------------------------------------------------
const server = spawn(process.execPath, ['apps/api/dist/server.js'], {
  cwd: root,
  stdio: ['ignore', 'ignore', 'inherit'],
  env: {
    ...process.env,
    NODE_ENV: 'production',
    LOG_LEVEL: 'error',
    HOST: '127.0.0.1',
    PORT: String(PORT),
    PUBLIC_ORIGIN: BASE,
    DATABASE_URL: env('TEST_DATABASE_URL'),
    DATABASE_POOL_MAX: process.env.LOAD_POOL_MAX ?? '10',
    AUTH_SECRET: randomBytes(32).toString('base64url'),
    STORAGE_BUCKET: 'elearning-e2e',
  },
});
const stop = () => server.kill();
process.on('exit', stop);

async function waitReady() {
  for (let i = 0; i < 120; i += 1) {
    try {
      if ((await fetch(`${BASE}/health/ready`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('server did not become ready');
}

// ---- helpers ------------------------------------------------------------------------
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(key) {
  const bits = Array.from(key, (c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const secret = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function post(path, body, cookie = '') {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE, cookie },
    body: JSON.stringify(body),
  });
  const cookies = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter((c) => !c.endsWith('='));
  return { res, cookie: cookies.join('; ') || cookie, json: await res.json().catch(() => null) };
}

// ---- seed ---------------------------------------------------------------------------
await waitReady();
const db = new pg.Pool({ connectionString: env('TEST_DATABASE_URL'), max: 2 });
const { rows: courses } = await db.query(
  `select id from courses where status = 'PUBLISHED' order by created_at limit 20`,
);
if (courses.length === 0) throw new Error('no published courses: run the E2E suite first');

const run = randomUUID().slice(0, 8);
const password = `Load-${randomBytes(12).toString('base64url')}`;
const digest = await hash(password, { algorithm: 2, memoryCost: 19_456, timeCost: 2 });
async function createUser(role, n) {
  const email = `load-${run}-${role.toLowerCase()}-${n}@example.test`;
  const { rows } = await db.query(
    `insert into users (name, email, role, status, email_verified)
     values ($1, $2, $3, 'ACTIVE', true) returning id`,
    [`Load ${role} ${n}`, email, role],
  );
  await db.query(
    `insert into accounts (user_id, account_id, provider_id, password)
     values ($1::uuid, $1::text, 'credential', $2)`,
    [rows[0].id, digest],
  );
  return { id: rows[0].id, email };
}
const clearIpLimits = () => db.query(`delete from rate_limits where key like '%:ip:%'`);

const admin = await createUser('ADMIN', 0);
await clearIpLimits();
let adminCookie = (await post('/api/v1/auth/sign-in', { email: admin.email, password })).cookie;
const setup = await post('/api/v1/me/two-factor/setup', { password }, adminCookie);
const key = new URL(setup.json.totpUri).searchParams.get('secret');
adminCookie = (await post('/api/v1/me/two-factor/confirm', { code: totp(key) }, adminCookie))
  .cookie;

const vus = [];
for (let n = 0; n < USERS; n += 1) {
  if (n % 25 === 0) await clearIpLimits();
  if (n < ADMINS) {
    vus.push({ role: 'ADMIN', cookie: adminCookie });
    continue;
  }
  const learner = await createUser('LEARNER', n);
  const course = courses[n % courses.length].id;
  await db.query(
    `insert into enrolments (course_id, learner_id, status, enrolled_by)
     values ($1, $2, 'ACTIVE', $3)`,
    [course, learner.id, admin.id],
  );
  const signIn = await post('/api/v1/auth/sign-in', { email: learner.email, password });
  if (!signIn.res.ok) throw new Error(`learner sign-in failed: ${signIn.res.status}`);
  vus.push({ role: 'LEARNER', cookie: signIn.cookie, course });
}
await db.end();

// ---- load ---------------------------------------------------------------------------
const results = new Map();
function record(label, ms, ok) {
  const entry = results.get(label) ?? { times: [], errors: 0 };
  entry.times.push(ms);
  if (!ok) entry.errors += 1;
  results.set(label, entry);
}
async function hit(label, path, cookie) {
  const started = performance.now();
  let ok;
  try {
    const res = await fetch(`${BASE}${path}`, { headers: { cookie } });
    await res.arrayBuffer();
    ok = res.ok;
  } catch {
    ok = false; // network error
  }
  record(label, performance.now() - started, ok);
}
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const learnerSteps = (vu) => [
  ['GET my courses', '/api/v1/learner/courses'],
  ['GET course page', `/api/v1/learner/courses/${vu.course}`],
  ['GET my results', `/api/v1/learner/courses/${vu.course}/results`],
  ['GET me', '/api/v1/me'],
];
const adminSteps = () => [
  ['GET admin dashboard', '/api/v1/admin/dashboard'],
  ['GET course analytics', `/api/v1/admin/courses/${pick(courses).id}/performance`],
  ['GET users list', '/api/v1/admin/users?page=1&pageSize=25'],
];

const deadline = Date.now() + SECONDS * 1000;
const started = Date.now();
await Promise.all(
  vus.map(async (vu) => {
    // Spread the start over 10 s so users do not arrive in one instant.
    await new Promise((resolve) => setTimeout(resolve, Math.random() * 10_000));
    for (let step = 0; Date.now() < deadline; step += 1) {
      const steps = vu.role === 'ADMIN' ? adminSteps() : learnerSteps(vu);
      const [label, path] = steps[step % steps.length];
      await hit(label, path, vu.cookie);
      await new Promise((resolve) => setTimeout(resolve, THINK_MS * (0.5 + Math.random())));
    }
  }),
);
const elapsed = (Date.now() - started) / 1000;
stop();

// Withdraw this run's Learners so the next run measures the same course sizes.
const cleanup = new pg.Pool({ connectionString: env('TEST_DATABASE_URL'), max: 1 });
await cleanup.query(
  `update enrolments set status = 'WITHDRAWN'
   where learner_id in (select id from users where email like $1)`,
  [`load-${run}-%`],
);
await cleanup.query(`update users set status = 'DEACTIVATED' where email like $1`, [
  `load-${run}-%`,
]);
await cleanup.end();

// ---- report -------------------------------------------------------------------------
const pct = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
const row = (label, { times, errors }) => {
  const s = [...times].sort((a, b) => a - b);
  const f = (v) => v.toFixed(0).padStart(6);
  return `| ${label.padEnd(20)} | ${String(s.length).padStart(6)} | ${((100 * errors) / s.length).toFixed(2).padStart(6)}% | ${f(pct(s, 50))} | ${f(pct(s, 95))} | ${f(pct(s, 99))} | ${f(s[s.length - 1])} |`;
};
const all = { times: [], errors: 0 };
for (const entry of results.values()) {
  all.times.push(...entry.times);
  all.errors += entry.errors;
}
console.log(
  `\n${USERS} virtual users (${ADMINS} Admin, ${USERS - ADMINS} Learner) for ${SECONDS} s,` +
    ` mean think time ${THINK_MS / 1000} s, ${courses.length} courses, ${(all.times.length / elapsed).toFixed(1)} requests/s\n`,
);
console.log('| Request              |  Count |  Errors |    p50 |    p95 |    p99 |    max |');
console.log('| -------------------- | -----: | ------: | -----: | -----: | -----: | -----: |');
for (const [label, entry] of [...results].sort()) console.log(row(label, entry));
console.log(row('All requests', all));
console.log('\nTimes in milliseconds, measured by the client on the same machine.');
process.exit(all.errors > 0 ? 1 : 0);
