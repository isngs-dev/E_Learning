import type { AdminAttempt } from '@elearning/contracts';
import { ArrowLeftIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Link, useParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues } from '../../lib/api-client.ts';
import { minutesLabel } from '../assessments/labels.ts';
import styles from '../assessments/Assessments.module.css';
import editor from '../courses/CourseEditor.module.css';
import { AnswerKey, LearnerAnswer } from '../assessments/QuestionView.tsx';
import { resultText } from '../learning/labels.ts';
import { attemptQuery, gradeAttempt, GRADING_KEY, releaseResult } from './api.ts';
import { ATTEMPT_STATUS, dateTime } from './labels.ts';

type Item = AdminAttempt['items'][number];

const marksLabel = (n: number) => `${String(n)} ${n === 1 ? 'mark' : 'marks'}`;

function GradeSummary({ item }: { item: Item }) {
  if (item.grade === null) return null;
  const who =
    item.grade.method === 'AUTO'
      ? 'Marked automatically'
      : item.grade.method === 'AI'
        ? 'Marked by AI against the rubric (final)'
        : `Graded by ${item.grade.graderName ?? 'an Admin'}`;
  return (
    <div>
      <p>
        <strong>
          {item.grade.awardedMarks} of {marksLabel(item.marks)}
        </strong>{' '}
        <span className={styles.meta}>
          · {who}, {dateTime.format(new Date(item.grade.gradedAt))}
        </span>
      </p>
      {item.grade.comment !== '' && <p className={styles.learnerText}>{item.grade.comment}</p>}
    </div>
  );
}

export function AttemptReviewPage() {
  const { attemptId = '' } = useParams();
  const queryClient = useQueryClient();
  const attempt = useQuery(attemptQuery(attemptId));
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const applied = (updated: AdminAttempt) => {
    queryClient.setQueryData(attemptQuery(updated.id).queryKey, updated);
    void queryClient.invalidateQueries({ queryKey: [...GRADING_KEY, 'queue'] });
    void queryClient.invalidateQueries({ queryKey: [...GRADING_KEY, 'assessment'] });
  };

  const grade = useMutation({
    mutationFn: (grades: { itemId: string; awardedMarks: number; comment: string }[]) =>
      gradeAttempt(attemptId, grades),
    onSuccess: (updated) => {
      applied(updated);
      setNotice({
        tone: 'success',
        text:
          updated.status === 'GRADED'
            ? updated.result?.releasedAt === null
              ? 'Grades saved. The result is held until you release it.'
              : 'Grades saved. The learner can now see the result.'
            : 'Grades saved.',
      });
    },
    onError: () => {
      setNotice(null);
    },
  });

  const release = useMutation({
    mutationFn: () => releaseResult(attemptId),
    onSuccess: (updated) => {
      applied(updated);
      setNotice({ tone: 'success', text: 'Result released. The learner can now see it.' });
    },
    onError: (error) => {
      setNotice({ tone: 'danger', text: error.message });
    },
  });

  if (attempt.isPending) {
    return (
      <p role="status" className={list.loading}>
        Loading attempt…
      </p>
    );
  }
  if (attempt.isError) {
    const missing = attempt.error instanceof ApiError && attempt.error.status === 404;
    return (
      <div className={list.page}>
        <PageHeader title={missing ? 'Attempt not found' : 'Attempt'} />
        <Banner
          tone="danger"
          actions={
            missing ? (
              <Link to="/admin/grading">Back to grading</Link>
            ) : (
              <Button
                variant="secondary"
                onPress={() => {
                  void attempt.refetch();
                }}
              >
                Try again
              </Button>
            )
          }
        >
          {missing ? 'This attempt does not exist.' : attempt.error.message}
        </Banner>
      </div>
    );
  }

  const data = attempt.data;
  const toGrade =
    data.status === 'PENDING_REVIEW' ? data.items.filter((i) => i.grade === null) : [];
  // Server errors point at /grades/<index>/…; show them on that question's fields.
  const serverErrors: Record<string, string> = {};
  if (grade.error instanceof ApiError) {
    for (const [path, message] of Object.entries(grade.error.fieldErrors)) {
      const [, index, field] = path.split('/');
      const itemId = grade.variables?.[Number(index)]?.itemId;
      if (itemId !== undefined) {
        serverErrors[`${field === 'comment' ? 'comment' : 'marks'}-${itemId}`] = message;
      }
    }
  }
  const status = ATTEMPT_STATUS[data.status];

  return (
    <div className={list.page}>
      <Link to="/admin/grading" className={editor.back}>
        <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
        Grading
      </Link>
      <PageHeader
        title={`${data.learner.name}: ${data.assessment.title}`}
        description={`${data.assessment.courseTitle} · Attempt ${String(data.attemptNo)} · Version ${String(data.versionNo)}${
          data.submittedAt === null
            ? ''
            : ` · Submitted ${dateTime.format(new Date(data.submittedAt))}${
                data.timedOut ? ' automatically when time ran out' : ''
              }`
        }${data.timeLimitMinutes === null ? '' : ` · Time limit ${minutesLabel(data.timeLimitMinutes)}`}`}
      />
      {notice !== null && <Banner tone={notice.tone}>{notice.text}</Banner>}

      <section aria-labelledby="result-heading" className={styles.section}>
        <h2 id="result-heading" className={editor.sectionTitle}>
          Result
        </h2>
        <p>
          <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
        </p>
        {data.result === null ? (
          <p className={styles.meta}>
            {data.status === 'IN_PROGRESS'
              ? 'The learner has not submitted this attempt yet.'
              : `Calculated when every answer is graded. Pass mark ${String(data.passMarkPercent)}%.`}
          </p>
        ) : (
          <>
            <p>
              {resultText(data.result)} · {data.result.passed ? 'Passed' : 'Not passed'}{' '}
              <span className={styles.meta}>(pass mark {data.passMarkPercent}%)</span>
            </p>
            <p className={styles.meta}>
              {data.result.releasedAt === null
                ? 'Held: the learner can’t see this result until you release it.'
                : `Shown to the learner since ${dateTime.format(new Date(data.result.releasedAt))}.`}
            </p>
            {data.result.releasedAt === null && (
              <div>
                <Button
                  isPending={release.isPending}
                  onPress={() => {
                    release.mutate();
                  }}
                >
                  Release result
                </Button>
              </div>
            )}
          </>
        )}
        <p>
          <Link to={`/admin/courses/${data.assessment.courseId}/assessments/${data.assessment.id}`}>
            Open the assessment
          </Link>
        </p>
      </section>

      <Form
        className={cx(styles.section)}
        aria-labelledby="answers-heading"
        validationErrors={serverErrors}
        onSubmit={(event) => {
          event.preventDefault();
          const values = formValues(event.currentTarget);
          grade.mutate(
            toGrade.map((i) => ({
              itemId: i.id,
              awardedMarks: Number(values[`marks-${i.id}`]),
              comment: values[`comment-${i.id}`] ?? '',
            })),
          );
        }}
      >
        <h2 id="answers-heading" className={editor.sectionTitle}>
          Answers
        </h2>
        {grade.isError && Object.keys(serverErrors).length === 0 && (
          <Banner tone="danger">{grade.error.message}</Banner>
        )}
        <ol className={styles.reviewList}>
          {data.items.map((item, index) => (
            <li key={item.id} className={styles.reviewItem}>
              <h3 className={styles.reviewStem}>
                {index + 1}. {item.question.stem}{' '}
                <span className={styles.meta}>({marksLabel(item.marks)})</span>
              </h3>
              <div className={styles.reviewColumns}>
                <div>
                  <p className={styles.reviewLabel}>Learner’s answer</p>
                  <LearnerAnswer question={item.question} answer={item.answer} />
                </div>
                <div>
                  <p className={styles.reviewLabel}>Answer key</p>
                  <AnswerKey question={item.question} />
                </div>
              </div>
              <GradeSummary item={item} />
              {toGrade.includes(item) && (
                <div className={styles.gradeFields}>
                  <TextField
                    name={`marks-${item.id}`}
                    label={`Marks for question ${String(index + 1)}`}
                    description={`Whole marks from 0 to ${String(item.marks)}.`}
                    inputMode="numeric"
                    isRequired
                    validate={(value) =>
                      /^\d+$/.test(value) && Number(value) <= item.marks
                        ? null
                        : `Enter whole marks from 0 to ${String(item.marks)}.`
                    }
                  />
                  <TextField
                    name={`comment-${item.id}`}
                    label={`Comment for question ${String(index + 1)} (optional)`}
                    description="Not shown to the learner."
                    multiline
                    maxLength={2000}
                  />
                </div>
              )}
            </li>
          ))}
        </ol>
        {toGrade.length > 0 && (
          <div>
            <Button type="submit" isPending={grade.isPending}>
              Save grades
            </Button>
          </div>
        )}
      </Form>
    </div>
  );
}
