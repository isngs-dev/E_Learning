# Scoring and performance formulas

Every figure the platform shows about a learner's performance comes from the rules below. They are deterministic: the same stored results always give the same figures. AI never sets or changes any of them.

Code: `apps/api/src/modules/attempts/rules.ts` (results, rule version `v1`) and `apps/api/src/modules/performance/rules.ts` (everything else). Tests sit beside each file.

## Number rules

- Percentages are stored and sent as strings with exactly 2 decimals, for example `85.71`.
- Calculations use whole numbers: marks, or hundredths of a percent. No floating-point arithmetic decides a figure.
- **Pass, strong, weak and benchmark checks compare exact ratios**, never a rounded percentage. For example 2 of 3 marks is shown as 66.67% but does not meet a 67% threshold.

## Attempt result (Sprint 5)

- **Marks:** automatic questions are all-or-nothing; descriptive answers get the Admin's marks; unanswered questions and blank descriptive answers score 0. No negative marking.
- **Percentage** = marks ÷ maximum × 100, rounded half up to 2 decimals.
- **Passed** when marks × 100 ≥ pass mark × maximum.
- **Which attempt counts:** the latest graded attempt of each assessment (D-02). A newer attempt still waiting for grading does not replace it until it is graded.

## Progress (D-12, answered 2026-12-05)

- A resource counts as done only when the learner marks it complete. Opening, playing or downloading it records nothing. The learner can undo the mark.
- An assessment counts as done when the learner has submitted an attempt, graded or not.
- **Course progress** = (required resources marked complete + published assessments submitted) ÷ (required resources + published assessments).
- **Module progress** uses the module's required resources and its pre- and post-assessments.
- Shown as a whole percent **rounded down**, so 100% means everything is done. Nothing to count gives no percentage.
- Optional resources, archived content and files not yet verified do not count.

## Pre/post change (D-15, answered 2026-12-05)

- **Change** = post-assessment percentage − pre-assessment percentage, in percentage points, using each one's latest graded result. Shown signed: `+18.00`, `0.00`, `-3.50`.
- Calculated for the course (course pre and post) and for each module (module pre and post) when both results exist.
- There are no band labels such as "strong improvement".

## Objective scores and strong or weak areas (R-PRF-03, answered 2026-12-05)

- **Objective score** = marks earned ÷ marks available on the questions mapped to that objective. It is pooled over the latest graded attempts of the course's post-assessments, module and course. A question mapped to two objectives counts fully in both.
- The same calculation over pre-assessments is shown as the starting point.
- **Strong** when the post score is 80% or more; **weak** when it is below 60%; otherwise neither. Exact comparison, no rounding.

## Benchmarks and KRAs (D-14)

A rule is met when its value is at or above its whole-number threshold.

| Metric                | Value                                                                  | Comparison                                |
| --------------------- | ---------------------------------------------------------------------- | ----------------------------------------- |
| Post-assessment score | Latest graded result of the module's, or the course's, post-assessment | marks × 100 ≥ threshold × maximum         |
| Improvement           | Change for the module or course, in points                             | change in hundredths ≥ threshold × 100    |
| Objective score       | Objective score above                                                  | marks × 100 ≥ threshold × marks available |

- When an input is missing (for example no graded post-assessment yet), the rule is **not measured yet**, which is neither met nor not met.
- Results are worked out from the current rule each time they are shown. When an Admin edits a rule, the audit event records the rule before and after (D-44).

## Course figures

- Only current enrolments (active or completed) are included; withdrawn learners are not. An optional batch filter narrows them further.
- **Averages** (progress, pre, post, change) are the mean of the learners who have that figure, rounded half away from zero to 2 decimals.
- **Passed the course post-assessment** counts learners whose latest graded course post-assessment passed, out of those with a result.
- For each benchmark: how many learners were measured and how many met it.
- Admin views use every graded result, including results not yet released to the learner.
