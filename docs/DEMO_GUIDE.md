# Local demo guide (Sprints 1 to 6)

A presenter's script for showing the platform to a project manager on your own machine. It covers everything built so far: sign-in and users, courses and content, learners and enrolment, assessments, the learner's experience, grading, progress and performance.

Plan about 45 minutes for the full walkthrough, or 20 minutes if you prepare the course beforehand (Part 2) and only show the highlights.

## Part 1: Start the application

### Before the meeting (once)

You need Node.js 24 and Docker Desktop. On this machine `.env`, the packages, the first Admin and the storage bucket are already set up. On a fresh machine, see "Getting started" in `README.md`.

Stay on the branch `sprint-6/performance-analytics`: Sprint 6 is not committed yet, so switching branches would hide it.

### Every time

1. Start **Docker Desktop** and wait until it says it is running.
2. Open PowerShell in the project folder and start the local services (database, email catcher, file storage):

   ```powershell
   npm run services:up
   ```

3. Bring the database up to date (safe to repeat; it only applies changes that are missing):

   ```powershell
   npm run db:migrate
   ```

4. Start the API, the background worker and the web app. Leave this window open:

   ```powershell
   npm run dev
   ```

5. Open these in the browser:

   | Address               | What it is                                                                                                           |
   | --------------------- | -------------------------------------------------------------------------------------------------------------------- |
   | http://127.0.0.1:5173 | The application                                                                                                      |
   | http://127.0.0.1:8025 | Mailpit: every email the app sends locally lands here (invitations, password links). Nothing is sent to real inboxes |

### Stopping

Press `Ctrl+C` in the window running `npm run dev`, then:

```powershell
npm run services:down
```

Your data stays in Docker volumes and is there next time.

### Two people at once

Admin and Learner each need their own sign-in. Use a normal browser window for the Admin and a **private (InPrivate/Incognito) window** for the learner, so both stay signed in side by side.

## Part 2: Prepare demo data (before the meeting)

The application has no demo accounts or sample data by design. Create them through the app; doing it once beforehand makes the meeting smooth and is itself a good rehearsal.

The data goes into your local development database. Use made-up addresses such as `learner.one@example.com`; Mailpit catches the emails.

Have ready: one or two small PDF files (any PDF, up to 100 MB) to upload as learning material.

Suggested demo course:

- **Course:** code `FS-101`, title "Fire Safety Basics".
- **Two modules:** "Fire Prevention" and "Using Extinguishers", each with one topic and one PDF resource.
- **Learning objectives:** "Identify fire hazards", "Choose the right extinguisher".
- **Assessments:** a course pre-assessment, a course post-assessment, and optionally a pre and post for one module. Use a short time limit (for example 5 minutes) on one of them to show the countdown, and include one descriptive question so you can show manual grading.
- **Benchmark:** "Course post-assessment score ≥ 70", flagged as a KRA.
- **Learners:** two learners in a batch "Plant A – January".

You can build all of this live in the meeting instead; the steps are the same as Part 3.

### Optional: five extra video courses and an unenrolled learner

To fill the catalogue, run this once with `npm run dev` running (the worker must be up to check the videos):

```powershell
npm run demo:seed -w @elearning/api
```

It adds five published courses, each with six modules of three topics and one short video per topic (90 videos): `AI-201` Generative AI at Work, `SEC-110` Cybersecurity Essentials, `DATA-150` Data Analytics with Python, `CLOUD-120` Cloud Computing Fundamentals and `ESG-130` Sustainability and ESG Reporting. The videos are 8-second title cards recorded with Playwright's Chromium and uploaded through the normal upload, check and scan path. Each course also gets one learning objective per module and published assessments: a course pre- and post-assessment (one question from each module, 20 minutes) and a pre- and post-assessment for every module (three questions, 10 minutes), all with a 70% pass mark and post-assessments using the same questions as their pre-assessment. It also adds the Learner Daniel Mensah, who is enrolled in nothing, so you can show the empty state and self-enrolment from the catalogue. Her generated password is appended to the git-ignored `.env.demo` and never printed. Courses and the learner that already exist are skipped. The script refuses to run with `NODE_ENV=production`.

## Part 3: The walkthrough

Each step says what to click and the point to make. "Say" lines are suggested talking points.

### Step 1. Sign-in and security (Sprint 1)

1. Open http://127.0.0.1:5173 and sign in as the Admin.
2. Point out the left navigation: Courses, Grading, Enrolments, Batches, Users, System status, Account.
3. Optional: sign out, click "Forgot your password?", send a code, and enter the 6-digit code from Mailpit with a new password on the same page.

Say: there are two roles only, Admin and Learner. Every action is checked on the server, not only hidden in the screen. There are no default passwords: the first Admin is created by a command, other Admins are invited by email, and learners create their own account after proving their email with a code. Sessions expire, and changing a password signs out other sessions.

### Step 2. Users (Sprint 1 and 3)

1. **In the private window**, open the sign-in page → "Create an account": name, email, password → Continue. Enter the 6-digit code from Mailpit → Create account. The learner is signed in and sees "My courses" (empty for now) and "Browse courses".
2. Back in the Admin window: **Users** shows the new learner. Search and filter the list; open the learner's page.
3. Optional: **Users** → "Invite Admin" invites another Admin by email (learners cannot be invited).

Say: an Admin can resend an invitation, deactivate and reactivate users. Email is the sign-in identity; only the name can be edited. The system stops an Admin from deactivating themselves or the last Admin. Every change is recorded in an audit log.

### Step 3. Building a course (Sprint 2)

1. **Courses** → create a course (code, title, summary, description). It starts as a Draft.
2. Add modules, then topics inside them, then a resource in each topic (upload the PDF). Show the Move up / Move down buttons.
3. Click Publish **before** the course is complete to show the checklist of what is missing, with links. Complete it and publish.

Say: files are stored privately. They are checked for type, size and file signature, and learners only get short-lived, signed links to them. Supported: MP4 and WebM video up to 2 GB; PDF, Word, PowerPoint and Excel up to 100 MB. A published course stays editable; removed items are archived, never deleted, so learner history is safe. A course can be deactivated: it becomes read-only for enrolled learners.

### Step 4. Batches and enrolment (Sprint 3)

1. **Batches** → create "Plant A – January".
2. **Enrolments** → enrol learners: pick the course, pick one or more learners (up to 100 at a time), pick the batch.
3. Show the enrolment list: search, filter by course, batch and status. Show "Withdraw" (with confirmation) and re-enrolling the same learner.
4. In the private window, refresh "My courses": the course appears. **Notifications** shows "You were added to the batch Plant A – January", and the same notice arrives by email in Mailpit.
5. Optional: in the private window, **Browse courses** lists every published course with its outline; "Enrol" adds the learner without a batch.

Say: only published courses can be assigned or chosen. Learners are told when an Admin puts them in a batch, in the app and by email. Enrolling someone twice never creates a duplicate. Withdrawing hides the course from the learner but keeps all their history; re-enrolling restores it.

### Step 5. Assessments (Sprint 4 and 5)

1. Open the course → **Assessments**. Show the stages: course pre-assessment, a pre and post for each module, the course post-assessment, with the state of each.
2. **Learning objectives:** add the two objectives.
3. Set up the course pre-assessment:
   - Add questions of each format: single choice, multiple select, true or false, descriptive (with a rubric that only Admins see). Each question has marks and at least one objective.
   - Under "Scoring and rules" set the pass mark and the **time limit** in minutes.
   - Preview it as a learner sees it (no answers shown).
   - Publish. If something is missing the builder lists it first.
4. Set up the course post-assessment. Show the pairing mode: "same questions" ("Copy questions from pre-assessment") or "equivalent objectives".
5. **Benchmarks and KRAs:** add "Course post-assessment score ≥ 70" and mark it as a KRA.

Say: a published assessment is frozen. Changes go into a new version, and learners who already took it stay linked to exactly what they saw; the database enforces this. One attempt per learner; an Admin can allow another. The time limit is set per assessment, from 1 to 480 minutes.

### Step 6. The learner's experience (Sprint 5 and 6)

Switch to the private window.

1. Open the course. Show "Your progress" at 0% and the modules **locked**, with the reason ("Submit “<pre-assessment title>” first.").
2. Start the pre-assessment. Show:
   - the **countdown** (it announces when 5 minutes and 1 minute are left);
   - answers saved as you go (the save status); close the tab and come back: the attempt continues;
   - Submit asks for confirmation and says how many questions are unanswered.
3. The result shows at once for automatic questions. With a descriptive question it says it is waiting for review. Correct answers are never shown.
4. The modules are now open, and progress has moved. Tick **Completed** on a resource: progress goes up again. Untick it to show that it can be undone.
5. The course post-assessment stays locked until every module post-assessment is submitted.

Say: progress counts required resources the learner marks complete plus assessments submitted. We record only the moment a learner ticks "Completed". There is no tracking of video watch-time, time spent or attendance, which are excluded from the scope. When time runs out, the saved answers are submitted automatically, even if the learner closed the browser.

### Step 7. Grading (Sprint 5)

Back in the Admin window.

1. **Grading** lists attempts waiting for review, oldest first. Open one.
2. Show the learner's answer next to the answer key or rubric. Give marks and a comment → Save grades.
3. In the private window, refresh: the learner now sees the result.
4. Optional: in the assessment builder, the Attempts section has "Allow another attempt" for a learner who has used theirs.

Say: automatic questions are graded the moment the learner submits, all or nothing, with no negative marking. Grades are append-only and every grant of another attempt is audited.

### Step 8. Performance (Sprint 6)

1. Open the course → **Performance**.
2. Show the summary: number of learners, average progress, average pre and post score, average change, how many passed the post-assessment.
3. Show the benchmark table: how many learners met each rule.
4. Use the **Batch** filter to show one cohort.
5. Click a learner's name: their progress, the change from pre to post in percentage points ("+33.34 points"), results per assessment, scores per objective marked **Strong** (80% or more) or **Weak** (below 60%), and each benchmark marked met, not met, or not measured yet.

Say: every figure comes from fixed, documented formulas (`docs/SCORING.md`), so the same results always give the same numbers. Pass marks and benchmarks compare exact values, so 66.67% does not count as reaching 67%. AI will only ever advise; it never sets marks or pass/fail.

### Step 9. System status (optional)

**System status** shows that the application server and the database are up.

## Part 4: Quality evidence (optional)

Results from the latest full check (5 December 2026): 114 unit tests, 84 integration tests and 92 browser tests on desktop, tablet and phone sizes, all passing. The browser tests include an automatic accessibility scan (WCAG 2.2 AA) on every screen. There are no high-severity dependency issues and no secrets in the code history. Details: `SPRINT_STATUS.md`.

To run the fast unit tests live (about 10 seconds):

```powershell
npm test
```

The integration tests take about a minute. They use a separate test database and do not touch your demo data:

```powershell
npm run test:integration
```

## Part 5: What comes next

| Sprint | Content                                                                           | Status                                                                     |
| ------ | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 7      | AI-assisted analysis: recommendations an Admin reviews (advisory only)            | Waits for two decisions: the review flow (D-05) and the AI provider (D-19) |
| 8      | Dashboards, reports and certificates, including the learner's own results view    | Planned                                                                    |
| 9      | Hardening and production readiness: load tests, backups, security review, staging | Planned                                                                    |

Decisions needed before going live: antivirus scanning for uploads (D-37), hosting region (D-28), encryption at rest (D-30), two-step sign-in for Admins (D-35). The Functional Scope of Work document (D-01) is still to be supplied.

## If something goes wrong

| Problem                  | Fix                                                                                                                               |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `services:up` fails      | Docker Desktop is not running yet. Start it, wait, run the command again                                                          |
| The page does not load   | Check the `npm run dev` window for errors; the app is at http://127.0.0.1:5173, not `localhost:3000`                              |
| No invitation email      | Open Mailpit at http://127.0.0.1:8025; the worker sends emails within a few seconds, so check that `npm run dev` is still running |
| Upload stays "checking"  | The worker checks files. Make sure `npm run dev` is running                                                                       |
| A port is already in use | Another copy of `npm run dev` is running. Close it and start again                                                                |
