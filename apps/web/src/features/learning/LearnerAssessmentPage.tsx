import type { Answer, LearnerAssessment, LearnerAttemptSummary } from '@elearning/contracts';
import { ArrowLeftIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import { cx } from '../../design-system/cx.ts';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { ApiError } from '../../lib/api-client.ts';
import { countsLabel, minutesLabel, STAGE_LABELS } from '../assessments/labels.ts';
import { QuestionInput } from '../assessments/QuestionView.tsx';
import {
  myAssessmentQuery,
  myCourseQuery,
  myCoursesQuery,
  saveAnswer,
  startAttempt,
  submitAttempt,
} from './api.ts';
import { assessmentStatus, isUnanswered, resultText } from './labels.ts';
import styles from './Learning.module.css';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

/** Typed answers are saved after a short pause, and at once when the box loses focus. */
const TYPING_PAUSE_MS = 1000;

/**
 * Saves each answer to the server as it changes. One request per question at a time; a
 * newer answer waits and replaces any older unsent one, so the last answer always wins.
 */
function useAutosave(attemptId: string, onTimeUp: () => void) {
  const queued = useRef(new Map<string, Answer | null>());
  const failed = useRef(new Map<string, Answer | null>());
  const running = useRef(new Map<string, Promise<void>>());
  const timers = useRef(new Map<string, number>());
  const [state, setState] = useState({ busy: 0, failed: 0, savedAt: null as string | null });

  const sync = () => {
    setState((s) => ({
      ...s,
      busy: running.current.size + timers.current.size,
      failed: failed.current.size,
    }));
  };

  const send = (itemId: string): Promise<void> => {
    const existing = running.current.get(itemId);
    if (existing !== undefined) return existing;
    const run = (async () => {
      while (queued.current.has(itemId)) {
        const answer = queued.current.get(itemId) ?? null;
        queued.current.delete(itemId);
        try {
          const { savedAt } = await saveAnswer(attemptId, itemId, answer);
          failed.current.delete(itemId);
          setState((s) => ({ ...s, savedAt }));
        } catch (error) {
          if (error instanceof ApiError && error.code === 'time-up') {
            queued.current.clear();
            onTimeUp();
            return;
          }
          if (!queued.current.has(itemId)) failed.current.set(itemId, answer);
        }
      }
    })().finally(() => {
      running.current.delete(itemId);
      sync();
    });
    running.current.set(itemId, run);
    sync();
    return run;
  };

  const sendNow = (itemId: string) => {
    window.clearTimeout(timers.current.get(itemId));
    timers.current.delete(itemId);
    void send(itemId);
  };

  const save = (itemId: string, answer: Answer | null, delay = 0) => {
    queued.current.set(itemId, answer);
    failed.current.delete(itemId);
    if (delay === 0) {
      sendNow(itemId);
      return;
    }
    window.clearTimeout(timers.current.get(itemId));
    timers.current.set(
      itemId,
      window.setTimeout(() => {
        sendNow(itemId);
      }, delay),
    );
    sync();
  };

  /** Sends everything waiting, retries failures, and reports whether all is saved. */
  const flush = async (): Promise<boolean> => {
    for (const [itemId, answer] of failed.current) queued.current.set(itemId, answer);
    failed.current.clear();
    for (const itemId of [...timers.current.keys()]) sendNow(itemId);
    for (const itemId of [...queued.current.keys()]) void send(itemId);
    await Promise.all(running.current.values());
    sync();
    return failed.current.size === 0;
  };

  // Typed text still waiting for its pause is sent when the page is left.
  useEffect(
    () => () => {
      for (const itemId of [...timers.current.keys()]) sendNow(itemId);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs only; runs on unmount
    [],
  );

  return { ...state, save, flush, saveNow: sendNow };
}

const clock = (seconds: number) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0 ? `${String(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};

/**
 * Counts down to the attempt's deadline. The server sends the seconds left, so the
 * learner's clock setting doesn't matter; `fetchedAt` is when those seconds were read.
 */
function Countdown({
  secondsLeft,
  fetchedAt,
  onTimeUp,
}: {
  secondsLeft: number;
  fetchedAt: number;
  onTimeUp: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil(secondsLeft - (now - fetchedAt) / 1000));
  const timeUp = useEffectEvent(onTimeUp);
  useEffect(() => {
    if (left === 0) {
      timeUp();
      return;
    }
    const timer = window.setTimeout(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [left, now]);
  const warning =
    left === 0
      ? 'Time is up.'
      : left <= 60
        ? 'Less than 1 minute left.'
        : left <= 300
          ? 'Less than 5 minutes left.'
          : '';
  return (
    <div className={cx(styles.countdown, warning !== '' && styles.countdownLow)}>
      <span>Time left</span>
      <span role="timer" aria-label="Time left" className={styles.clock}>
        {clock(left)}
      </span>
      <span role="status" className={styles.countdownNote}>
        {warning}
      </span>
    </div>
  );
}

function AttemptForm({
  data,
  attempt,
  fetchedAt,
  onSubmitted,
}: {
  data: LearnerAssessment;
  attempt: NonNullable<LearnerAssessment['attempt']>;
  fetchedAt: number;
  onSubmitted: (next: LearnerAssessment, timedOut: boolean) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, Answer | null>>(() =>
    Object.fromEntries(attempt.items.map((i) => [i.id, i.answer])),
  );
  const [timeUp, setTimeUp] = useState(false);
  const autosave = useAutosave(attempt.id, () => {
    endAttempt();
  });
  const [confirming, setConfirming] = useState(false);
  const unanswered = attempt.items.filter((i) => isUnanswered(answers[i.id])).length;

  const submit = useMutation({
    mutationFn: async () => {
      if (!(await autosave.flush())) {
        throw new Error('Some answers could not be saved. Check your connection and try again.');
      }
      return submitAttempt(attempt.id);
    },
    onSuccess: (next) => {
      setConfirming(false);
      onSubmitted(next, false);
    },
  });

  // When time runs out, answers still waiting are sent (the server accepts them for a few
  // seconds), then the attempt is submitted. If this fails, the server submits it anyway.
  const finish = useMutation({
    mutationFn: async () => {
      await autosave.flush();
      return submitAttempt(attempt.id);
    },
    onSuccess: (next) => {
      onSubmitted(next, true);
    },
  });
  const ending = useRef(false);
  function endAttempt() {
    if (ending.current) return;
    ending.current = true;
    setTimeUp(true);
    setConfirming(false);
    finish.mutate();
  }

  const status =
    autosave.failed > 0
      ? null
      : autosave.busy > 0
        ? 'Saving…'
        : autosave.savedAt !== null
          ? `All answers saved at ${time.format(new Date(autosave.savedAt))}.`
          : 'Your answers are saved as you go.';

  return (
    <form
      className={styles.attempt}
      aria-labelledby="attempt-heading"
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      <h2 id="attempt-heading" className={styles.sectionTitle}>
        Attempt {attempt.attemptNo}
      </h2>
      {attempt.secondsLeft === null ? (
        <p className={styles.muted}>
          There is no time limit. You can leave and come back; your answers are kept.
        </p>
      ) : (
        <>
          <p className={styles.muted}>
            {data.timeLimitMinutes === null
              ? ''
              : `Time limit: ${minutesLabel(data.timeLimitMinutes)}. `}
            The clock keeps running if you leave. When time is up, your saved answers are submitted.
          </p>
          <Countdown
            secondsLeft={attempt.secondsLeft}
            fetchedAt={fetchedAt}
            onTimeUp={endAttempt}
          />
        </>
      )}
      {timeUp && (
        <Banner
          tone={finish.isError ? 'danger' : 'info'}
          title="Time is up"
          actions={
            finish.isError ? (
              <Button
                variant="secondary"
                onPress={() => {
                  finish.mutate();
                }}
              >
                Try again
              </Button>
            ) : undefined
          }
        >
          {finish.isError
            ? 'We couldn’t reach the server. Your saved answers will still be submitted.'
            : 'Submitting your saved answers…'}
        </Banner>
      )}
      <ol className={styles.questions} inert={timeUp}>
        {attempt.items.map((item, index) => (
          <li key={item.id} className={styles.question}>
            <QuestionInput
              question={item.question}
              number={index + 1}
              marks={item.marks}
              answer={answers[item.id] ?? null}
              onChange={(answer) => {
                setAnswers((a) => ({ ...a, [item.id]: answer }));
                autosave.save(
                  item.id,
                  answer,
                  answer?.type === 'DESCRIPTIVE' ? TYPING_PAUSE_MS : 0,
                );
              }}
              onBlur={() => {
                autosave.saveNow(item.id);
              }}
            />
          </li>
        ))}
      </ol>

      <div className={styles.submitBar}>
        <p role="status" className={styles.muted}>
          {status}
        </p>
        {autosave.failed > 0 && (
          <Banner
            tone="danger"
            actions={
              <Button
                variant="secondary"
                onPress={() => {
                  void autosave.flush();
                }}
              >
                Try again
              </Button>
            }
          >
            Some answers could not be saved. Check your connection and try again.
          </Banner>
        )}
        <Button
          isDisabled={timeUp}
          onPress={() => {
            submit.reset();
            setConfirming(true);
          }}
        >
          Submit answers
        </Button>
      </div>

      <Dialog title="Submit your answers?" isOpen={confirming} onOpenChange={setConfirming}>
        <p>
          {unanswered === 0
            ? 'You have answered every question.'
            : `${String(unanswered)} of ${String(attempt.items.length)} questions are unanswered and will score 0.`}
        </p>
        <p>You can’t change your answers after submitting.</p>
        {data.attemptsAllowed - data.attemptsUsed === 0 && (
          <p className={styles.muted}>This is your last allowed attempt.</p>
        )}
        {submit.isError && <Banner tone="danger">{submit.error.message}</Banner>}
        <DialogActions>
          <Button
            variant="secondary"
            onPress={() => {
              setConfirming(false);
            }}
          >
            Keep answering
          </Button>
          <Button
            isPending={submit.isPending}
            onPress={() => {
              submit.mutate();
            }}
          >
            Submit answers
          </Button>
        </DialogActions>
      </Dialog>
    </form>
  );
}

function LatestAttempt({ latest, focus }: { latest: LearnerAttemptSummary; focus: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) heading.current?.focus();
  }, [focus]);
  const submitted =
    latest.submittedAt === null
      ? ''
      : `Submitted ${dateTime.format(new Date(latest.submittedAt))}. `;
  return (
    <section className={styles.panel} aria-labelledby="latest-heading">
      <h2 id="latest-heading" ref={heading} tabIndex={-1} className={styles.sectionTitle}>
        {latest.attemptNo === 1
          ? 'Your result'
          : `Your result, attempt ${String(latest.attemptNo)}`}
      </h2>
      {latest.result !== null ? (
        <>
          <p className={styles.result}>
            <StatusLabel tone={latest.result.passed ? 'success' : 'danger'}>
              {latest.result.passed ? 'Passed' : 'Not passed'}
            </StatusLabel>
            <span>{resultText(latest.result)}</span>
          </p>
          <p className={styles.muted}>{submitted}Correct answers are not shown.</p>
        </>
      ) : (
        <p className={styles.muted}>
          {submitted}
          {latest.status === 'PENDING_REVIEW'
            ? 'Your written answers are being marked. Your result usually appears here within a few minutes.'
            : 'Your result appears here when an Admin releases it.'}
        </p>
      )}
    </section>
  );
}

export function LearnerAssessmentPage() {
  const { assessmentId = '' } = useParams();
  const queryClient = useQueryClient();
  const query = useQuery(myAssessmentQuery(assessmentId));
  const [justSubmitted, setJustSubmitted] = useState<'manual' | 'timed-out' | null>(null);

  const update = (next: LearnerAssessment) => {
    queryClient.setQueryData(myAssessmentQuery(assessmentId).queryKey, next);
    void queryClient.invalidateQueries({ queryKey: myCourseQuery(next.courseId).queryKey });
    void queryClient.invalidateQueries({ queryKey: myCoursesQuery().queryKey, exact: true });
  };
  const start = useMutation({ mutationFn: () => startAttempt(assessmentId), onSuccess: update });

  if (query.isPending) {
    return (
      <p role="status" className={styles.muted}>
        Loading assessment…
      </p>
    );
  }
  if (query.isError) {
    const missing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div className={styles.page}>
        <PageHeader title={missing ? 'Assessment not available' : 'Assessment'} />
        <Banner
          tone="danger"
          actions={
            missing ? (
              <Link to="/learner/courses">Back to my courses</Link>
            ) : (
              <Button
                variant="secondary"
                onPress={() => {
                  void query.refetch();
                }}
              >
                Try again
              </Button>
            )
          }
        >
          {missing ? 'This assessment is not available to you.' : query.error.message}
        </Banner>
      </div>
    );
  }

  const data = query.data;
  const context = [
    STAGE_LABELS[data.stage],
    ...(data.moduleTitle === null ? [] : [data.moduleTitle]),
    countsLabel(data.questionCount, data.totalMarks),
  ].join(' · ');
  const status = assessmentStatus(data);

  return (
    <div className={styles.page}>
      <Link to={`/learner/courses/${data.courseId}`} className={styles.back}>
        <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
        {data.courseTitle}
      </Link>
      <PageHeader title={data.title} description={context} />
      {/* Pass or fail is shown once, in the result panel. */}
      {(data.state === 'AVAILABLE' ||
        data.state === 'IN_PROGRESS' ||
        (data.latest?.result ?? null) === null) && (
        <p>
          <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
        </p>
      )}

      {data.attempt !== null ? (
        <AttemptForm
          key={data.attempt.id}
          data={data}
          attempt={data.attempt}
          fetchedAt={query.dataUpdatedAt}
          onSubmitted={(next, timedOut) => {
            setJustSubmitted(timedOut ? 'timed-out' : 'manual');
            update(next);
          }}
        />
      ) : (
        <>
          {justSubmitted === 'manual' && (
            <Banner tone="success">Your answers have been submitted.</Banner>
          )}
          {justSubmitted === 'timed-out' && (
            <Banner tone="info" title="Time is up">
              Your saved answers have been submitted.
            </Banner>
          )}
          {data.state === 'LOCKED' && (
            <Banner tone="info" title="Not open yet">
              {data.lockedReason}
            </Banner>
          )}
          {data.state === 'CLOSED' && (
            <Banner tone="info">
              This assessment no longer takes attempts for your enrolment.
            </Banner>
          )}
          {data.latest !== null && (
            <LatestAttempt latest={data.latest} focus={justSubmitted !== null} />
          )}
          {data.state === 'AVAILABLE' && (
            <section className={styles.panel} aria-labelledby="start-heading">
              <h2 id="start-heading" className={styles.sectionTitle}>
                {data.attemptsUsed === 0 ? 'Before you start' : 'Another attempt'}
              </h2>
              <ul className={styles.rules}>
                <li>
                  {data.timeLimitMinutes === null
                    ? 'There is no time limit.'
                    : `Time limit: ${minutesLabel(data.timeLimitMinutes)}, counted from when you start. The clock keeps running if you leave the page. When time is up, your saved answers are submitted.`}{' '}
                  Your answers are saved as you go.
                </li>
                <li>You submit once; answers can’t be changed after that.</li>
                <li>
                  Attempts allowed: {data.attemptsAllowed}. Used: {data.attemptsUsed}.
                </li>
              </ul>
              {start.isError && <Banner tone="danger">{start.error.message}</Banner>}
              <div>
                <Button
                  isPending={start.isPending}
                  onPress={() => {
                    start.mutate();
                  }}
                >
                  {data.attemptsUsed === 0 ? 'Start assessment' : 'Start new attempt'}
                </Button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
