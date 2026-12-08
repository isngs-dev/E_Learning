import {
  isPostStage,
  MAX_TIME_LIMIT_MINUTES,
  PairingModeSchema,
  QUESTION_TYPES,
  type AdminAssessment,
  type AssessmentItem,
  type PairingMode,
} from '@elearning/contracts';
import { ArrowLeftIcon, PlusIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Link, useNavigate, useParams } from 'react-router';
import { ActionMenu, type MenuAction } from '../../design-system/components/ActionMenu.tsx';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { Select } from '../../design-system/components/Select.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues } from '../../lib/api-client.ts';
import editor from '../courses/CourseEditor.module.css';
import {
  archiveAssessment,
  ASSESSMENTS_KEY,
  assessmentQuery,
  moveItem,
  objectivesQuery,
  removeItem,
  renameAssessment,
  runAssessmentAction,
  updateDraftSettings,
  type AssessmentAction,
} from './api.ts';
import styles from './Assessments.module.css';
import {
  countsLabel,
  dateFormat,
  minutesLabel,
  PAIRING_LABELS,
  STAGE_LABELS,
  VERSION_STATUS,
} from './labels.ts';
import { QuestionForm } from './QuestionDialog.tsx';
import { AnswerKey, QuestionInput } from './QuestionView.tsx';
import { AttemptsSection } from '../grading/AttemptsSection.tsx';

interface Notice {
  tone: 'success' | 'danger';
  text: string;
  problems?: { path: string; message: string }[];
}

type Confirm = 'remove-assessment' | 'copy-pre' | null;

const ACTION_DONE: Record<AssessmentAction, string> = {
  publish: 'Published. Learners will take this version from now on.',
  versions: 'New draft version created from the published one.',
  'copy-pre-questions': 'Questions copied from the pre-assessment.',
};

export function AssessmentBuilderPage() {
  const { assessmentId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const assessment = useQuery(assessmentQuery(assessmentId));
  const courseId = assessment.data?.courseId ?? '';
  const objectives = useQuery({ ...objectivesQuery(courseId), enabled: courseId !== '' });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [questionTarget, setQuestionTarget] = useState<{ item?: AssessmentItem } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);

  function applied(updated: AdminAssessment) {
    queryClient.setQueryData(assessmentQuery(updated.id).queryKey, updated);
    void queryClient.invalidateQueries({ queryKey: [...ASSESSMENTS_KEY, 'course'] });
  }

  const change = useMutation({
    mutationFn: (run: () => Promise<AdminAssessment>) => run(),
    onSuccess: applied,
    onError: (error) => {
      setNotice({ tone: 'danger', text: error.message });
    },
  });

  const action = useMutation({
    mutationFn: (name: AssessmentAction) => runAssessmentAction(assessmentId, name),
    onSuccess: (updated, name) => {
      applied(updated);
      setConfirm(null);
      setNotice({ tone: 'success', text: ACTION_DONE[name] });
    },
    onError: (error) => {
      setConfirm(null);
      const problems = error instanceof ApiError ? error.problem?.errors : undefined;
      setNotice({
        tone: 'danger',
        text: error.message,
        ...(problems === undefined ? {} : { problems }),
      });
    },
  });

  const remove = useMutation({
    mutationFn: () => archiveAssessment(assessmentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY });
      void navigate(`/admin/courses/${courseId}/assessments`);
    },
    onError: (error) => {
      setConfirm(null);
      setNotice({ tone: 'danger', text: error.message });
    },
  });

  if (assessment.isPending) {
    return (
      <p role="status" className={list.loading}>
        Loading assessment…
      </p>
    );
  }
  if (assessment.isError) {
    return (
      <div className={editor.page}>
        <PageHeader title="Assessment" />
        <Banner
          tone="danger"
          title="This assessment could not be loaded"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void assessment.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {assessment.error.message}
        </Banner>
      </div>
    );
  }

  const data = assessment.data;
  const working = data.working;
  const isDraft = working.status === 'DRAFT';
  const everPublished = data.versions.some((v) => v.status !== 'DRAFT');
  const paired = isPostStage(data.stage) && data.counterpart !== null;
  const busy = change.isPending || action.isPending;
  const objectiveText = new Map((objectives.data?.items ?? []).map((o) => [o.id, o.statement]));
  const status = VERSION_STATUS[working.status];

  const questionActions = (item: AssessmentItem, index: number): MenuAction[] => [
    {
      id: 'edit',
      label: 'Edit',
      onAction: () => {
        setNotice(null);
        setQuestionTarget({ item });
      },
    },
    ...(index > 0
      ? [
          {
            id: 'up',
            label: 'Move up',
            onAction: () => {
              change.mutate(() => moveItem(item.id, 'up'));
            },
          },
        ]
      : []),
    ...(index < working.items.length - 1
      ? [
          {
            id: 'down',
            label: 'Move down',
            onAction: () => {
              change.mutate(() => moveItem(item.id, 'down'));
            },
          },
        ]
      : []),
    {
      id: 'remove',
      label: 'Remove',
      tone: 'danger' as const,
      onAction: () => {
        setNotice(null);
        change.mutate(() => removeItem(item.id));
      },
    },
  ];

  return (
    <div className={editor.page}>
      <Link to={`/admin/courses/${data.courseId}/assessments`} className={editor.back}>
        <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
        Assessments · {data.courseTitle}
      </Link>
      <PageHeader
        title={data.title}
        description={[STAGE_LABELS[data.stage], data.moduleTitle, data.courseTitle]
          .filter((part) => part !== null)
          .join(' · ')}
        actions={
          <>
            <Button
              variant="secondary"
              onPress={() => {
                setPreviewing(true);
              }}
            >
              Preview
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setNotice(null);
                setRenaming(true);
              }}
            >
              Rename
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setNotice(null);
                setConfirm('remove-assessment');
              }}
            >
              Delete
            </Button>
            {isDraft ? (
              <Button
                isPending={action.isPending && action.variables === 'publish'}
                isDisabled={busy}
                onPress={() => {
                  setNotice(null);
                  action.mutate('publish');
                }}
              >
                {action.isPending && action.variables === 'publish' ? 'Publishing…' : 'Publish'}
              </Button>
            ) : (
              <Button
                isPending={action.isPending && action.variables === 'versions'}
                isDisabled={busy}
                onPress={() => {
                  setNotice(null);
                  action.mutate('versions');
                }}
              >
                Create new version
              </Button>
            )}
          </>
        }
      />

      <div className={editor.statusRow}>
        <StatusLabel
          tone={status.tone}
        >{`Version ${String(working.versionNo)} · ${status.label}`}</StatusLabel>
        <span className={editor.muted}>
          {countsLabel(working.questionCount, working.totalMarks)}
        </span>
        {!isDraft && (
          <span className={editor.muted}>
            Published versions can’t be changed. Create a new version to make changes; learners keep
            this one until the new version is published.
          </span>
        )}
      </div>

      {notice !== null && (
        <Banner
          tone={notice.tone}
          {...(notice.problems === undefined ? {} : { title: notice.text })}
        >
          {notice.problems === undefined ? (
            notice.text
          ) : (
            <ul className={editor.problems}>
              {notice.problems.map((p) => (
                <li key={`${p.path}${p.message}`}>{p.message}</li>
              ))}
            </ul>
          )}
        </Banner>
      )}

      {isDraft && data.publishProblems.length > 0 && notice?.problems === undefined && (
        <section aria-labelledby="checklist-heading" className={styles.section}>
          <h2 id="checklist-heading" className={editor.sectionTitle}>
            Before you can publish
          </h2>
          <ul className={editor.problems}>
            {data.publishProblems.map((p) => (
              <li key={`${p.path}${p.message}`}>{p.message}</li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="settings-heading" className={styles.section}>
        <h2 id="settings-heading" className={editor.sectionTitle}>
          Scoring and rules
        </h2>
        {isDraft ? (
          <SettingsForm
            key={`${working.id}-${String(working.passMarkPercent)}-${String(working.pairingMode)}-${String(working.policy.timeLimitMinutes)}`}
            data={data}
            paired={paired}
            onSaved={(updated) => {
              applied(updated);
              setNotice({ tone: 'success', text: 'Settings saved.' });
            }}
          />
        ) : (
          <dl className={styles.policy}>
            <dt>Pass mark</dt>
            <dd>
              {working.passMarkPercent === null ? '—' : `${String(working.passMarkPercent)}%`}
            </dd>
            {paired && working.pairingMode !== null && (
              <>
                <dt>Pairing</dt>
                <dd>{PAIRING_LABELS[working.pairingMode].label}</dd>
              </>
            )}
          </dl>
        )}
        <dl className={styles.policy} aria-label="Attempt and result rules">
          <dt>Attempts</dt>
          <dd>One; an Admin can allow another. The latest graded attempt counts.</dd>
          <dt>Time limit</dt>
          <dd>
            {working.policy.timeLimitMinutes === null
              ? 'None.'
              : `${minutesLabel(working.policy.timeLimitMinutes)} from the start. When time is up, the learner’s saved answers are submitted.`}
          </dd>
          <dt>Results</dt>
          <dd>
            {working.policy.resultRelease === 'AFTER_GRADING'
              ? 'Shown to the learner as soon as every answer is graded.'
              : 'Shown to the learner after an Admin releases each result.'}{' '}
            Correct answers are never shown.
          </dd>
          <dt>Marking</dt>
          <dd>Automatic formats are all-or-nothing. No negative marking.</dd>
        </dl>
        <p className={styles.meta}>
          Each version keeps the rules it was published with. A blank descriptive answer scores 0;
          other descriptive answers are marked by AI against the rubric, and that mark is final. If
          AI is unavailable, an Admin grades them.
        </p>
      </section>

      {paired && data.counterpart !== null && (
        <section aria-labelledby="pairing-heading" className={styles.section}>
          <h2 id="pairing-heading" className={editor.sectionTitle}>
            Pre-assessment
          </h2>
          <p>
            <Link to={`/admin/courses/${data.courseId}/assessments/${data.counterpart.id}`}>
              {data.counterpart.title}
            </Link>{' '}
            <span className={editor.muted}>
              {data.counterpart.publishedVersionNo === null
                ? '· not published yet'
                : `· published v${String(data.counterpart.publishedVersionNo)}`}
            </span>
          </p>
          {isDraft && data.counterpart.publishedVersionNo !== null && (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setNotice(null);
                setConfirm('copy-pre');
              }}
            >
              Copy questions from pre-assessment
            </Button>
          )}
        </section>
      )}

      <section aria-labelledby="questions-heading" className={styles.section} aria-busy={busy}>
        <div className={editor.sectionHeader}>
          <h2 id="questions-heading" className={editor.sectionTitle}>
            Questions
          </h2>
          {isDraft && (
            <Button
              variant="secondary"
              onPress={() => {
                setNotice(null);
                setQuestionTarget({});
              }}
            >
              <PlusIcon aria-hidden="true" size={18} weight="bold" />
              Add question
            </Button>
          )}
        </div>
        {working.items.length === 0 ? (
          <div className={editor.empty}>
            <p className={editor.emptyTitle}>No questions yet</p>
            <p className={editor.muted}>
              Add questions in any format and link each to a learning objective.
            </p>
          </div>
        ) : (
          <ol className={styles.questions}>
            {working.items.map((item, index) => (
              <li key={item.id} className={styles.question}>
                <div className={styles.questionHeader}>
                  <span className={styles.meta}>
                    {`Question ${String(index + 1)} · ${QUESTION_TYPES[item.question.type].label} · ${String(item.marks)} ${item.marks === 1 ? 'mark' : 'marks'}`}
                  </span>
                  {isDraft && (
                    <ActionMenu
                      label={`Actions for question ${String(index + 1)}`}
                      actions={questionActions(item, index)}
                    />
                  )}
                </div>
                <p className={styles.stem}>{item.question.stem}</p>
                <AnswerKey question={item.question} />
                <ul className={styles.tags} aria-label="Learning objectives">
                  {item.objectiveIds.map((id) => (
                    <li key={id}>{objectiveText.get(id) ?? 'Objective'}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </section>

      {data.versions.some((v) => v.status !== 'DRAFT') && (
        <AttemptsSection assessmentId={data.id} />
      )}

      <section aria-labelledby="history-heading" className={styles.section}>
        <h2 id="history-heading" className={editor.sectionTitle}>
          Version history
        </h2>
        <div
          className={list.tableWrap}
          role="region"
          aria-labelledby="history-caption"
          tabIndex={0}
        >
          <table className={list.table}>
            <caption id="history-caption" className="visually-hidden">
              Versions of this assessment
            </caption>
            <thead>
              <tr>
                <th scope="col">Version</th>
                <th scope="col">Status</th>
                <th scope="col">Questions</th>
                <th scope="col">Marks</th>
                <th scope="col">Published</th>
              </tr>
            </thead>
            <tbody>
              {data.versions.map((v) => (
                <tr key={v.id}>
                  <td>{v.versionNo}</td>
                  <td>
                    <StatusLabel tone={VERSION_STATUS[v.status].tone}>
                      {VERSION_STATUS[v.status].label}
                    </StatusLabel>
                  </td>
                  <td>{v.questionCount}</td>
                  <td>{v.totalMarks}</td>
                  <td className={list.date}>
                    {v.publishedAt === null ? '—' : dateFormat.format(new Date(v.publishedAt))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Dialog
        title={questionTarget?.item === undefined ? 'Add a question' : 'Edit question'}
        isOpen={questionTarget !== null}
        onOpenChange={(open) => {
          if (!open) setQuestionTarget(null);
        }}
      >
        {questionTarget !== null && (
          <QuestionForm
            assessmentId={data.id}
            item={questionTarget.item}
            objectives={objectives.data?.items ?? []}
            onSaved={(updated) => {
              applied(updated);
              setNotice({
                tone: 'success',
                text: questionTarget.item === undefined ? 'Question added.' : 'Question saved.',
              });
              setQuestionTarget(null);
            }}
          />
        )}
      </Dialog>

      <Dialog title="Rename assessment" isOpen={renaming} onOpenChange={setRenaming}>
        {renaming && (
          <RenameForm
            data={data}
            onSaved={(updated) => {
              applied(updated);
              setRenaming(false);
              setNotice({ tone: 'success', text: 'Assessment renamed.' });
            }}
          />
        )}
      </Dialog>

      <Dialog title={`Preview: ${data.title}`} isOpen={previewing} onOpenChange={setPreviewing}>
        <p className={list.dialogText}>
          What learners see for version {working.versionNo}. Answers here are not saved.
        </p>
        {working.items.length === 0 ? (
          <p className={list.dialogText}>There are no questions yet.</p>
        ) : (
          <ol className={styles.preview}>
            {working.items.map((item, index) => (
              <li key={item.id}>
                <QuestionInput question={item.question} number={index + 1} marks={item.marks} />
              </li>
            ))}
          </ol>
        )}
        <DialogActions>
          <Button slot="close">Close preview</Button>
        </DialogActions>
      </Dialog>

      <Dialog
        title={confirm === 'copy-pre' ? 'Replace the questions?' : 'Delete this assessment?'}
        role="alertdialog"
        isOpen={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      >
        <p className={list.dialogText}>
          {confirm === 'copy-pre'
            ? 'Every question in this draft is replaced with a copy of the published pre-assessment’s questions.'
            : everPublished
              ? 'Learners will no longer see or take it, and it no longer opens or holds back any content. Attempts and results already recorded are kept. Any attempt in progress is submitted with the answers saved so far. This can’t be undone, but you can set up this stage again.'
              : 'The draft and its questions are deleted. You can set up this stage again later.'}
        </p>
        <DialogActions>
          <Button
            variant="secondary"
            slot="close"
            isDisabled={action.isPending || remove.isPending}
          >
            Cancel
          </Button>
          <Button
            variant="danger"
            isPending={action.isPending || remove.isPending}
            onPress={() => {
              if (confirm === 'copy-pre') action.mutate('copy-pre-questions');
              else remove.mutate();
            }}
          >
            {confirm === 'copy-pre' ? 'Replace questions' : 'Delete assessment'}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
}

const PAIRING_OPTIONS = PairingModeSchema.options.map((m) => ({
  id: m,
  label: PAIRING_LABELS[m].label,
}));

function SettingsForm({
  data,
  paired,
  onSaved,
}: {
  data: AdminAssessment;
  paired: boolean;
  onSaved: (a: AdminAssessment) => void;
}) {
  const [pairingMode, setPairingMode] = useState<PairingMode | null>(data.working.pairingMode);
  const save = useMutation({
    mutationFn: (values: Record<string, string>) =>
      updateDraftSettings(data.id, {
        passMarkPercent: values.passMarkPercent === '' ? null : Number(values.passMarkPercent),
        pairingMode,
        timeLimitMinutes: values.timeLimitMinutes === '' ? null : Number(values.timeLimitMinutes),
      }),
    onSuccess: onSaved,
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  return (
    <>
      {save.isError && Object.keys(fieldErrors).length === 0 && (
        <Banner tone="danger">{save.error.message}</Banner>
      )}
      <Form
        className={cx(styles.settings)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(formValues(event.currentTarget));
        }}
      >
        <TextField
          label="Pass mark (%)"
          name="passMarkPercent"
          type="number"
          inputMode="numeric"
          description="A whole number from 1 to 100"
          defaultValue={
            data.working.passMarkPercent === null ? '' : String(data.working.passMarkPercent)
          }
        />
        <TextField
          label="Time limit (minutes)"
          name="timeLimitMinutes"
          type="number"
          inputMode="numeric"
          description="Whole minutes from 1 to 480. When time is up, saved answers are submitted."
          validate={(value) =>
            value === '' ||
            (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= MAX_TIME_LIMIT_MINUTES)
              ? null
              : 'Use whole minutes from 1 to 480 (8 hours).'
          }
          defaultValue={
            data.working.policy.timeLimitMinutes === null
              ? ''
              : String(data.working.policy.timeLimitMinutes)
          }
        />
        {paired && (
          <Select
            label="Pairing with the pre-assessment"
            options={PAIRING_OPTIONS}
            value={pairingMode}
            {...(pairingMode === null
              ? {}
              : { description: PAIRING_LABELS[pairingMode].description })}
            onChange={setPairingMode}
          />
        )}
        <Button type="submit" variant="secondary" isPending={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save settings'}
        </Button>
      </Form>
    </>
  );
}

function RenameForm({
  data,
  onSaved,
}: {
  data: AdminAssessment;
  onSaved: (a: AdminAssessment) => void;
}) {
  const save = useMutation({
    mutationFn: (title: string) => renameAssessment(data.id, title),
    onSuccess: onSaved,
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  return (
    <>
      {save.isError && Object.keys(fieldErrors).length === 0 && (
        <Banner tone="danger">{save.error.message}</Banner>
      )}
      <Form
        className={cx(list.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(formValues(event.currentTarget).title ?? '');
        }}
      >
        <TextField
          label="Title"
          name="title"
          description="Learners see this title."
          defaultValue={data.title}
          maxLength={200}
          isRequired
          autoFocus
        />
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" isPending={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </DialogActions>
      </Form>
    </>
  );
}
