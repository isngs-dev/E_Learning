import type { AssessmentStage, AssessmentSummary } from '@elearning/contracts';
import { ArrowLeftIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Link, useNavigate, useParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues } from '../../lib/api-client.ts';
import editor from '../courses/CourseEditor.module.css';
import { ASSESSMENTS_KEY, courseAssessmentsQuery, createAssessment } from './api.ts';
import styles from './Assessments.module.css';
import { BenchmarksSection } from './BenchmarksSection.tsx';
import { countsLabel, STAGE_LABELS } from './labels.ts';
import { ObjectivesSection } from './ObjectivesSection.tsx';

interface Slot {
  stage: AssessmentStage;
  moduleId: string | null;
  /** Shown in the row and used as the default title. */
  label: string;
  optional: boolean;
}

type Notice = { tone: 'success' | 'danger'; text: string } | null;

function StageState({ a }: { a: AssessmentSummary }) {
  if (a.publishedVersionNo === null) return <StatusLabel tone="info">Draft</StatusLabel>;
  return (
    <StatusLabel tone="success">
      {a.draftVersionNo === null
        ? `Published v${String(a.publishedVersionNo)}`
        : `Published v${String(a.publishedVersionNo)}, draft v${String(a.draftVersionNo)}`}
    </StatusLabel>
  );
}

export function CourseAssessmentsPage() {
  const { courseId = '' } = useParams();
  const overview = useQuery(courseAssessmentsQuery(courseId));
  const [notice, setNotice] = useState<Notice>(null);
  const [settingUp, setSettingUp] = useState<Slot | null>(null);

  if (overview.isPending) {
    return (
      <p role="status" className={list.loading}>
        Loading assessments…
      </p>
    );
  }
  if (overview.isError) {
    return (
      <div className={editor.page}>
        <PageHeader title="Assessments" />
        <Banner
          tone="danger"
          title="Assessments could not be loaded"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void overview.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {overview.error.message}
        </Banner>
      </div>
    );
  }

  const data = overview.data;
  const find = (stage: AssessmentStage, moduleId: string | null) =>
    data.assessments.find((a) => a.stage === stage && a.moduleId === moduleId);

  const row = (slot: Slot) => {
    const a = find(slot.stage, slot.moduleId);
    return (
      <li key={`${slot.stage}-${slot.moduleId ?? 'course'}`} className={styles.row}>
        <span className={styles.main}>
          <span className={styles.rowTitle}>{a?.title ?? slot.label}</span>
          <span className={styles.meta}>
            {a === undefined
              ? `${STAGE_LABELS[slot.stage]}${slot.optional ? ' · optional' : ''} · not set up`
              : `${STAGE_LABELS[slot.stage]} · ${countsLabel(a.questionCount, a.totalMarks)}`}
          </span>
        </span>
        <span className={styles.side}>
          {a === undefined ? (
            <Button
              variant="secondary"
              onPress={() => {
                setNotice(null);
                setSettingUp(slot);
              }}
            >
              Set up<span className="visually-hidden"> {slot.label}</span>
            </Button>
          ) : (
            <>
              <StageState a={a} />
              <Link
                to={`/admin/courses/${data.courseId}/assessments/${a.id}`}
                className={editor.link}
              >
                Open<span className="visually-hidden"> {a.title}</span>
              </Link>
            </>
          )}
        </span>
      </li>
    );
  };

  return (
    <div className={editor.page}>
      <Link to={`/admin/courses/${data.courseId}`} className={editor.back}>
        <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
        {data.courseTitle}
      </Link>
      <PageHeader title="Assessments" description={`${data.courseCode} · ${data.courseTitle}`} />

      {notice !== null && <Banner tone={notice.tone}>{notice.text}</Banner>}

      <section aria-labelledby="stages-heading" className={styles.section}>
        <h2 id="stages-heading" className={editor.sectionTitle}>
          Assessment stages
        </h2>
        <p className={editor.muted}>
          Learners take the course pre-assessment first and the course post-assessment last. Module
          assessments are optional.
        </p>
        <ul className={styles.rows} aria-label="Course stages">
          {row({
            stage: 'COURSE_PRE',
            moduleId: null,
            label: 'Course pre-assessment',
            optional: false,
          })}
        </ul>
        {data.modules.map((m, i) => (
          <div key={m.id}>
            <p className={styles.groupLabel} id={`stage-module-${m.id}`}>
              Module {i + 1}: {m.title}
            </p>
            <ul className={styles.rows} aria-labelledby={`stage-module-${m.id}`}>
              {row({
                stage: 'MODULE_PRE',
                moduleId: m.id,
                label: `${m.title} pre-assessment`,
                optional: true,
              })}
              {row({
                stage: 'MODULE_POST',
                moduleId: m.id,
                label: `${m.title} post-assessment`,
                optional: true,
              })}
            </ul>
          </div>
        ))}
        <ul className={styles.rows} aria-label="Final stage">
          {row({
            stage: 'COURSE_POST',
            moduleId: null,
            label: 'Course post-assessment',
            optional: false,
          })}
        </ul>
      </section>

      <ObjectivesSection courseId={courseId} onNotice={setNotice} />
      <BenchmarksSection courseId={courseId} modules={data.modules} onNotice={setNotice} />

      <Dialog
        title={
          settingUp === null
            ? 'Set up assessment'
            : `Set up ${STAGE_LABELS[settingUp.stage].toLowerCase()}`
        }
        isOpen={settingUp !== null}
        onOpenChange={(open) => {
          if (!open) setSettingUp(null);
        }}
      >
        {settingUp !== null && <SetUpForm courseId={courseId} slot={settingUp} />}
      </Dialog>
    </div>
  );
}

function SetUpForm({ courseId, slot }: { courseId: string; slot: Slot }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (title: string) =>
      createAssessment(courseId, { stage: slot.stage, moduleId: slot.moduleId, title }),
    onSuccess: (a) => {
      void queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY });
      void navigate(`/admin/courses/${courseId}/assessments/${a.id}`);
    },
  });
  const fieldErrors = create.error instanceof ApiError ? create.error.fieldErrors : {};
  return (
    <>
      {create.isError && Object.keys(fieldErrors).length === 0 && (
        <Banner tone="danger">{create.error.message}</Banner>
      )}
      <Form
        className={cx(list.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate(formValues(event.currentTarget).title ?? '');
        }}
      >
        <TextField
          label="Title"
          name="title"
          description="Learners see this title."
          defaultValue={slot.label}
          maxLength={200}
          isRequired
          autoFocus
        />
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={create.isPending}>
            Cancel
          </Button>
          <Button type="submit" isPending={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create draft'}
          </Button>
        </DialogActions>
      </Form>
    </>
  );
}
