import type { Enrolment } from '@elearning/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Link } from 'react-router';
import { ActionMenu, type MenuAction } from '../../design-system/components/ActionMenu.tsx';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import styles from '../../design-system/components/ListPage.module.css';
import { Select } from '../../design-system/components/Select.tsx';
import { SortHeader } from '../../design-system/components/SortHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError } from '../../lib/api-client.ts';
import { COURSE_STATUS } from '../courses/labels.ts';
import {
  BATCHES_KEY,
  batchesQuery,
  changeEnrolmentBatch,
  ENROLMENTS_KEY,
  withdrawEnrolment,
} from './api.ts';
import { ENROLMENT_STATUS } from './labels.ts';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const NO_BATCH = 'none';

export interface EnrolmentTableProps {
  items: readonly Enrolment[];
  caption: string;
  /** On a learner's own page the learner column is left out. */
  showLearner?: boolean;
  sort: { sort: string; direction: 'asc' | 'desc' };
  onSort: (changes: { sort: string; direction: 'asc' | 'desc' }) => void;
  busy: boolean;
  onNotice: (notice: { tone: 'success' | 'danger'; text: string }) => void;
}

export function EnrolmentTable({
  items,
  caption,
  showLearner = true,
  sort,
  onSort,
  busy,
  onNotice,
}: EnrolmentTableProps) {
  const queryClient = useQueryClient();
  const [withdrawing, setWithdrawing] = useState<Enrolment | null>(null);
  const [moving, setMoving] = useState<Enrolment | null>(null);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ENROLMENTS_KEY });
    void queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
  };

  const withdraw = useMutation({
    mutationFn: (e: Enrolment) => withdrawEnrolment(e.id),
    onSuccess: (e) => {
      onNotice({
        tone: 'success',
        text: `${e.learner.name} has been withdrawn from ${e.course.title}. Their records are kept.`,
      });
      setWithdrawing(null);
      refresh();
    },
    onError: (error) => {
      onNotice({ tone: 'danger', text: error.message });
      setWithdrawing(null);
    },
  });

  function actionsFor(e: Enrolment): MenuAction[] {
    const actions: MenuAction[] = [
      {
        id: 'batch',
        label: 'Change batch',
        onAction: () => {
          setMoving(e);
        },
      },
    ];
    if (e.status === 'ACTIVE') {
      actions.push({
        id: 'withdraw',
        label: 'Withdraw',
        tone: 'danger',
        onAction: () => {
          setWithdrawing(e);
        },
      });
    }
    return actions;
  }

  const captionId = `enrolments-caption-${showLearner ? 'all' : 'learner'}`;
  return (
    <>
      <div
        className={styles.tableWrap}
        role="region"
        aria-labelledby={captionId}
        tabIndex={0}
        aria-busy={busy}
      >
        <table className={styles.table}>
          <caption id={captionId} className="visually-hidden">
            {caption}
          </caption>
          <thead>
            <tr>
              {showLearner && (
                <SortHeader label="Learner" field="learner" query={sort} onSort={onSort} />
              )}
              <SortHeader label="Course" field="course" query={sort} onSort={onSort} />
              <th scope="col">Batch</th>
              <th scope="col">Status</th>
              <SortHeader label="Enrolled" field="enrolledAt" query={sort} onSort={onSort} />
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((e) => {
              const status = ENROLMENT_STATUS[e.status];
              const subject = showLearner
                ? `${e.learner.name} in ${e.course.title}`
                : e.course.title;
              return (
                <tr key={e.id}>
                  {showLearner && (
                    <td>
                      <Link to={`/admin/users/${e.learner.id}`} className={styles.name}>
                        {e.learner.name}
                      </Link>
                      <span className={styles.email}>{e.learner.email}</span>
                    </td>
                  )}
                  <td>
                    <Link to={`/admin/courses/${e.course.id}`} className={styles.name}>
                      {e.course.title}
                    </Link>
                    <span className={styles.email}>
                      {e.course.code}
                      {e.course.status !== 'PUBLISHED' &&
                        ` · ${COURSE_STATUS[e.course.status].label}`}
                    </span>
                  </td>
                  <td>{e.batch?.name ?? '—'}</td>
                  <td>
                    <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
                  </td>
                  <td className={styles.date}>{dateFormat.format(new Date(e.enrolledAt))}</td>
                  <td className={styles.actionsCell}>
                    <ActionMenu label={`Actions for ${subject}`} actions={actionsFor(e)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Dialog
        role="alertdialog"
        title={
          withdrawing === null
            ? 'Withdraw learner'
            : `Withdraw ${withdrawing.learner.name} from ${withdrawing.course.title}?`
        }
        isOpen={withdrawing !== null}
        onOpenChange={(open) => {
          if (!open) setWithdrawing(null);
        }}
      >
        <p className={styles.dialogText}>
          The course disappears from their pages straight away. Their records are kept, and
          enrolling them again restores this enrolment.
        </p>
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={withdraw.isPending}>
            Cancel
          </Button>
          <Button
            variant="danger"
            isPending={withdraw.isPending}
            onPress={() => {
              if (withdrawing !== null) withdraw.mutate(withdrawing);
            }}
          >
            {withdraw.isPending ? 'Withdrawing…' : 'Withdraw'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        title="Change batch"
        isOpen={moving !== null}
        onOpenChange={(open) => {
          if (!open) setMoving(null);
        }}
      >
        {moving !== null && (
          <ChangeBatchForm
            enrolment={moving}
            onDone={(e) => {
              onNotice({
                tone: 'success',
                text:
                  e.batch === null
                    ? `${e.learner.name} is no longer in a batch for ${e.course.title}.`
                    : `${e.learner.name} is now in ${e.batch.name} for ${e.course.title}.`,
              });
              setMoving(null);
              refresh();
            }}
          />
        )}
      </Dialog>
    </>
  );
}

function ChangeBatchForm({
  enrolment,
  onDone,
}: {
  enrolment: Enrolment;
  onDone: (e: Enrolment) => void;
}) {
  const batches = useQuery(batchesQuery('ACTIVE'));
  const [batchId, setBatchId] = useState(enrolment.batch?.id ?? NO_BATCH);
  const save = useMutation({
    mutationFn: () => changeEnrolmentBatch(enrolment.id, batchId === NO_BATCH ? null : batchId),
    onSuccess: onDone,
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  const options = [
    { id: NO_BATCH, label: 'No batch' },
    ...(batches.data?.items ?? []).map((b) => ({ id: b.id, label: b.name })),
  ];
  // An archived current batch stays selectable so the form shows the truth.
  if (enrolment.batch !== null && !options.some((o) => o.id === enrolment.batch?.id)) {
    options.push({ id: enrolment.batch.id, label: `${enrolment.batch.name} (archived)` });
  }
  return (
    <>
      <p className={styles.dialogText}>
        {enrolment.learner.name} in {enrolment.course.title}
      </p>
      {save.isError && fieldErrors.batchId === undefined && (
        <Banner tone="danger">{save.error.message}</Banner>
      )}
      <Form
        className={cx(styles.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <Select
          label="Batch"
          name="batchId"
          options={options}
          value={batchId}
          onChange={(value) => {
            setBatchId(value ?? NO_BATCH);
          }}
        />
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" isPending={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save batch'}
          </Button>
        </DialogActions>
      </Form>
    </>
  );
}
