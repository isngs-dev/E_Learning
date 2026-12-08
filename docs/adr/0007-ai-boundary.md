# ADR 0007: AI provider adapter, data minimisation and advisory-only boundary

- Status: Accepted 2026-12-05 (D-05, D-19, D-45). Live use waits for the organisation to accept Anthropic's data-processing terms.
- Date: 2026-12-04, revised 2026-12-05 (Sprint 7)
- Owner: Engineering

## Decision

- The `ai` module (`apps/api/src/modules/ai/`) defines a provider-neutral interface, `AiProvider`. The only adapter is Anthropic Claude through the official SDK (`@anthropic-ai/sdk`), model Claude Haiku 5.5 (`claude-haiku-5-5`, configurable to another priced model with `AI_MODEL`).
- An Admin requests each analysis. It runs as the worker job `ai.analyse`. The output is constrained by a JSON schema (structured output) and validated again with the same Zod schema; anything else is stored as `INVALID_OUTPUT` and never shown.
- The `ai` module writes only `ai_analyses`. A unit test fails if it writes another table. It reads results through the performance and attempts services and has no path to `attempt_results`, `response_grades` or benchmark rules.
- Provenance per analysis: model, prompt version, SHA-256 of the data sent, token usage and estimated cost. A monthly cap (`AI_MONTHLY_BUDGET_USD`, default $50) refuses new requests once reached.
- AI is off (`AI_ENABLED=false`) until the provider's data-processing terms are accepted. When it is off, failing or over budget, learning, assessments, grading and performance are unaffected.
- Admin review first (D-05): an analysis is shown to the learner only after an Admin approves it, labelled as AI-generated advice that does not change marks.
- Revised 2026-12-07 (D-05 revised): a worker sweep (`ai.queue-course-completions`, every minute) creates one automatic analysis per graded, released course post-assessment attempt from the last 7 days, linked by `trigger_attempt_id`. It is shown to the learner as soon as it is ready, without Admin review, labelled as unchecked AI advice. The prompt (v2) also gets the published courses the learner is not enrolled in (code, title, summary; at most 30) and may suggest up to 3; the server keeps only codes it sent and shows a suggestion only while that course is published and not joined. Nothing happens while AI is off or over budget.
- Revised 2026-12-08 (D-05 revised again): the sweep also takes graded, released module post-assessment attempts. Their analysis is told the moment (`MODULE_FINISHED`) and the module's title, gets no course catalogue, and is shown to the learner straight away as "Study suggestions after <module>". Prompt v3 adds `moment` and `finishedModule`. Archived assessments and learners with an analysis still being prepared are skipped. My courses lists the next courses from each finished course's latest summary, still filtered to published courses the learner has not joined. Cost: one small request per graded module post-assessment attempt, within the same monthly cap.
- Revised 2026-12-07 (D-49): the worker sweep `ai.grade-written-answers` (every minute) marks the written answers of attempts waiting for grading (submitted in the last 7 days). The AI module calls the provider and records each run in `ai_gradings`; the marks are written by the attempts service (`applyAiGrades`) as `AI` grades, so the module still never writes grade or result tables. This sends the question, the **rubric**, the maximum marks and the learner's answer (shortened like other free text, escaped inside `<marking_data>`); never the learner's name, email or other answers. Marking runs count against the same monthly budget.
- Risk accepted with that revision: Admin review was the control for answers a model might infer (e.g. true-or-false questions) and for unsuitable wording. For automatic analyses the remaining controls are the prompt rules, the strict output schema and plain-text rendering.

## Data flow and privacy review

| Step    | What happens                                                                                                                                                                                                                                |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Request | An Admin clicks "Generate AI analysis". The API checks the switch, that the learner has a graded result, the budget and that no analysis is already being prepared, then stores a `PENDING` row and queues the job in the same transaction. |
| Prepare | The worker builds the data from the learner's latest graded attempts (D-45).                                                                                                                                                                |
| Send    | One HTTPS request from the worker to the Anthropic API. 60-second timeout, two SDK retries for timeouts, rate limits and server errors; no other retries, so the budget is never spent twice.                                               |
| Store   | The validated insight, token usage and estimated cost, or the failure reason. The prompt itself is not stored or logged; logs carry only the analysis id, token counts and error kind.                                                      |
| Review  | An Admin approves or rejects once (audited). The learner sees the latest approved insight on their course page.                                                                                                                             |

**Sent:** course title; learning objective statements; the learner's progress percentage, objective scores, pre/post figures and benchmark results; for each latest graded attempt, the question text, option texts, the learner's answer, whether it earned full marks, marks and the grader's comment.

**Never sent:** the learner's name, email, batch or any identifier; answer keys and rubrics; other learners' data; uploaded course files; audit or account data. Free text is shortened (questions 1,500 characters, answers 3,000, options 300, comments 1,000) and marked as shortened.

**Prompt injection:** learner text is untrusted. The data is sent as JSON inside a labelled `<learner_data>` block with `<`, `>` and `&` escaped, so learner text cannot close the block. The instructions say to treat the block as data and never follow instructions in it. The output can only be the schema's four text fields; it is rendered as plain text, never HTML or links, and nothing in it is executed. An Admin reads every analysis before a learner can.

**Answer confidentiality (R-ASM-07):** answer keys and rubrics are not sent, and the instructions forbid revealing correct answers. For true-or-false questions a model could infer the answer from "wrong"; Admin review is the control.

**Provider terms, retention and region:** to be confirmed by the organisation before `AI_ENABLED` is set to `true` (D-19): Anthropic's commercial terms and data processing addendum, whether API inputs are used for training (by default they are not under commercial terms), retention period, and processing region. Learner data must not be used for model training (Guardrails §4).

## Consequences

- Swapping provider means one new `AiProvider` implementation and its price entry; the rest of the module and the UI do not change.
- Estimated cost uses list prices in `rules.ts`; update them when prices change. The provider's invoice is authoritative.
- Costs per analysis are small (Claude Haiku 5.5: $0.10 per million input tokens and $0.50 per million output tokens up to 100K-token prompts, so a typical analysis costs well under one cent).
