import { MAX_ENROL_AT_ONCE } from '@elearning/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Checkbox } from '../../design-system/components/Checkbox.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import styles from '../../design-system/components/ListPage.module.css';
import { Select } from '../../design-system/components/Select.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError } from '../../lib/api-client.ts';
import { coursesQuery } from '../courses/api.ts';
import { usersQuery } from '../users/api.ts';
import { BATCHES_KEY, batchesQuery, ENROLMENTS_KEY, enrolLearners, enrolSummary } from './api.ts';
import dialogStyles from './Enrolments.module.css';

export interface EnrolDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Course chosen up front, e.g. when the list is filtered by course. */
  courseId?: string | undefined;
  /** Enrol this learner only (a learner's page): no learner picker. */
  learner?: { id: string; name: string } | undefined;
  onEnrolled: (message: string) => void;
}

const NO_BATCH = 'none';

/** Enrols learners into a published course, optionally in a batch. */
export function EnrolDialog({ isOpen, onOpenChange, learner, ...props }: EnrolDialogProps) {
  return (
    <Dialog
      title={learner === undefined ? 'Enrol learners' : `Assign a course to ${learner.name}`}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
    >
      {/* Rendered only while open, so every opening starts from a clean form. */}
      <EnrolForm
        learner={learner}
        {...props}
        onClose={() => {
          onOpenChange(false);
        }}
      />
    </Dialog>
  );
}

function EnrolForm({
  courseId: initialCourseId,
  learner,
  onEnrolled,
  onClose,
}: Omit<EnrolDialogProps, 'isOpen' | 'onOpenChange'> & { onClose: () => void }) {
  const queryClient = useQueryClient();
  const [courseId, setCourseId] = useState<string | null>(initialCourseId ?? null);
  const [batchId, setBatchId] = useState<string>(NO_BATCH);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ReadonlyMap<string, string>>(
    () => new Map(learner === undefined ? [] : [[learner.id, learner.name]]),
  );
  const [missing, setMissing] = useState<string | null>(null);

  // ponytail: first 100 published courses by title; add a search box if catalogues grow past that.
  const courses = useQuery(
    coursesQuery({ status: 'PUBLISHED', sort: 'title', direction: 'asc', pageSize: 100 }),
  );
  const batches = useQuery(batchesQuery('ACTIVE'));
  const learners = useQuery({
    ...usersQuery({ role: 'LEARNER', search, sort: 'name', direction: 'asc', pageSize: 20 }),
    enabled: learner === undefined,
  });

  const enrol = useMutation({
    mutationFn: (target: string) =>
      enrolLearners(target, {
        learnerIds: [...selected.keys()],
        batchId: batchId === NO_BATCH ? null : batchId,
      }),
    onSuccess: (result) => {
      onEnrolled(enrolSummary(result));
      void queryClient.invalidateQueries({ queryKey: ENROLMENTS_KEY });
      void queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
      onClose();
    },
  });

  const fieldErrors = enrol.error instanceof ApiError ? enrol.error.fieldErrors : {};
  const ids = [...selected.keys()];
  const learnerErrors = Object.entries(fieldErrors)
    .filter(([path]) => path.startsWith('learnerIds/'))
    .map(([path, message]) => ({ path, message }));
  const otherError =
    enrol.isError && learnerErrors.length === 0 && fieldErrors.batchId === undefined
      ? enrol.error.message
      : null;

  const courseOptions = (courses.data?.items ?? []).map((c) => ({
    id: c.id,
    label: `${c.title} (${c.code})`,
  }));
  const batchOptions = [
    { id: NO_BATCH, label: 'No batch' },
    ...(batches.data?.items ?? []).map((b) => ({ id: b.id, label: b.name })),
  ];
  const visibleLearners = (learners.data?.items ?? []).filter((l) => l.status !== 'DEACTIVATED');

  function toggle(id: string, name: string, on: boolean) {
    setMissing(null);
    setSelected((previous) => {
      const next = new Map(previous);
      if (on) next.set(id, name);
      else next.delete(id);
      return next;
    });
  }

  return (
    <>
      {otherError !== null && <Banner tone="danger">{otherError}</Banner>}
      {learnerErrors.length > 0 && (
        <Banner tone="danger" title="Some learners can’t be enrolled">
          <ul className={cx(dialogStyles.problemList)}>
            {learnerErrors.map((e) => (
              <li key={e.path}>{e.message}</li>
            ))}
          </ul>
        </Banner>
      )}
      {courses.isSuccess && courseOptions.length === 0 && (
        <Banner tone="info">
          There are no published courses yet. Publish a course before enrolling learners.
        </Banner>
      )}
      <Form
        className={cx(styles.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          if (courseId === null) return;
          if (selected.size === 0) {
            setMissing('Choose at least one learner.');
            return;
          }
          enrol.mutate(courseId);
        }}
      >
        <Select
          label="Course"
          description="Only published courses can take new enrolments."
          options={courseOptions}
          value={courseId}
          onChange={setCourseId}
          placeholder={courses.isPending ? 'Loading courses…' : 'Select…'}
          isRequired
        />
        <Select
          label="Batch"
          name="batchId"
          description="Optional. Groups learners for batch reports."
          options={batchOptions}
          value={batchId}
          onChange={(value) => {
            setBatchId(value ?? NO_BATCH);
          }}
        />
        {learner === undefined && (
          <fieldset className={cx(dialogStyles.picker)}>
            <legend className={cx(dialogStyles.legend)}>Learners</legend>
            <TextField
              label="Find learners"
              description="Name or email address"
              type="search"
              value={search}
              onChange={setSearch}
            />
            <p role="status" className={cx(dialogStyles.count)}>
              {selected.size === 0
                ? 'No learners selected'
                : `${String(selected.size)} ${selected.size === 1 ? 'learner' : 'learners'} selected`}
              {selected.size > 0 && (
                <Button
                  variant="tertiary"
                  onPress={() => {
                    setSelected(new Map());
                  }}
                >
                  Clear
                </Button>
              )}
            </p>
            {learners.isPending && <p className={cx(styles.loading)}>Loading learners…</p>}
            {learners.isError && <Banner tone="danger">{learners.error.message}</Banner>}
            {learners.isSuccess && visibleLearners.length === 0 && (
              <p className={cx(dialogStyles.muted)}>No learners match “{search}”.</p>
            )}
            <ul className={cx(dialogStyles.options)}>
              {visibleLearners.map((l) => (
                <li key={l.id}>
                  <Checkbox
                    isSelected={selected.has(l.id)}
                    isDisabled={!selected.has(l.id) && selected.size >= MAX_ENROL_AT_ONCE}
                    onChange={(on) => {
                      toggle(l.id, l.name, on);
                    }}
                  >
                    {`${l.name} · ${l.email}`}
                  </Checkbox>
                </li>
              ))}
            </ul>
            {missing !== null && (
              <p className={cx(dialogStyles.error)} role="alert">
                {missing}
              </p>
            )}
          </fieldset>
        )}
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={enrol.isPending}>
            Cancel
          </Button>
          <Button type="submit" isPending={enrol.isPending}>
            {enrol.isPending
              ? 'Enrolling…'
              : learner === undefined
                ? `Enrol${ids.length > 0 ? ` ${String(ids.length)}` : ''}`
                : 'Assign course'}
          </Button>
        </DialogActions>
      </Form>
    </>
  );
}
