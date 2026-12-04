import type { Objective } from '@elearning/contracts';
import { PlusIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { ActionMenu } from '../../design-system/components/ActionMenu.tsx';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues } from '../../lib/api-client.ts';
import editor from '../courses/CourseEditor.module.css';
import {
  ASSESSMENTS_KEY,
  createObjective,
  objectivesQuery,
  setObjectiveArchived,
  updateObjective,
} from './api.ts';
import styles from './Assessments.module.css';

type Editing = { mode: 'create' } | { mode: 'edit'; objective: Objective } | null;

export function ObjectivesSection({
  courseId,
  onNotice,
}: {
  courseId: string;
  onNotice: (notice: { tone: 'success' | 'danger'; text: string } | null) => void;
}) {
  const queryClient = useQueryClient();
  const objectives = useQuery(objectivesQuery(courseId));
  const [editing, setEditing] = useState<Editing>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ASSESSMENTS_KEY });

  const archive = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      setObjectiveArchived(id, archived),
    onSuccess: (o) => {
      onNotice({
        tone: 'success',
        text:
          o.status === 'ARCHIVED'
            ? 'Objective archived. Questions that use it keep it, but it can’t be chosen for new ones.'
            : 'Objective active again.',
      });
      void refresh();
    },
    onError: (error) => {
      onNotice({ tone: 'danger', text: error.message });
    },
  });

  const items = objectives.data?.items;
  return (
    <section aria-labelledby="objectives-heading" className={styles.section}>
      <div className={editor.sectionHeader}>
        <h2 id="objectives-heading" className={editor.sectionTitle}>
          Learning objectives
        </h2>
        <Button
          variant="secondary"
          onPress={() => {
            onNotice(null);
            setEditing({ mode: 'create' });
          }}
        >
          <PlusIcon aria-hidden="true" size={18} weight="bold" />
          Add objective
        </Button>
      </div>
      <p className={editor.muted}>
        Every question is linked to at least one objective, so results can be compared objective by
        objective.
      </p>

      {objectives.isError && <Banner tone="danger">{objectives.error.message}</Banner>}
      {objectives.isPending && (
        <p role="status" className={list.loading}>
          Loading objectives…
        </p>
      )}
      {items?.length === 0 && (
        <div className={editor.empty}>
          <p className={editor.emptyTitle}>No objectives yet</p>
          <p className={editor.muted}>Add the objectives this course should achieve.</p>
        </div>
      )}
      {items !== undefined && items.length > 0 && (
        <ol className={styles.rows} aria-label="Learning objectives">
          {items.map((o) => (
            <li key={o.id} className={cx(styles.row, o.status === 'ARCHIVED' && styles.archived)}>
              <span className={styles.rowTitle}>{o.statement}</span>
              <span className={styles.side}>
                {o.status === 'ARCHIVED' && <StatusLabel tone="neutral">Archived</StatusLabel>}
                <ActionMenu
                  label={`Actions for objective ${o.statement}`}
                  actions={[
                    {
                      id: 'edit',
                      label: 'Edit',
                      onAction: () => {
                        onNotice(null);
                        setEditing({ mode: 'edit', objective: o });
                      },
                    },
                    {
                      id: 'archive',
                      label: o.status === 'ACTIVE' ? 'Archive' : 'Reactivate',
                      onAction: () => {
                        onNotice(null);
                        archive.mutate({ id: o.id, archived: o.status === 'ACTIVE' });
                      },
                    },
                  ]}
                />
              </span>
            </li>
          ))}
        </ol>
      )}

      <Dialog
        title={editing?.mode === 'edit' ? 'Edit objective' : 'Add an objective'}
        isOpen={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        {editing !== null && (
          <ObjectiveForm
            courseId={courseId}
            objective={editing.mode === 'edit' ? editing.objective : undefined}
            onSaved={() => {
              onNotice({
                tone: 'success',
                text: editing.mode === 'edit' ? 'Objective saved.' : 'Objective added.',
              });
              setEditing(null);
              void refresh();
            }}
          />
        )}
      </Dialog>
    </section>
  );
}

function ObjectiveForm({
  courseId,
  objective,
  onSaved,
}: {
  courseId: string;
  objective: Objective | undefined;
  onSaved: () => void;
}) {
  const save = useMutation({
    mutationFn: (statement: string) =>
      objective === undefined
        ? createObjective(courseId, statement)
        : updateObjective(objective.id, statement),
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
          save.mutate(formValues(event.currentTarget).statement ?? '');
        }}
      >
        <TextField
          label="Objective"
          name="statement"
          description="What a learner should be able to do, for example “Choose the right fire extinguisher”."
          defaultValue={objective?.statement ?? ''}
          maxLength={500}
          multiline
          isRequired
          autoFocus
        />
        {objective !== undefined && (
          <p className={list.dialogText}>
            Reword only to correct or clarify. Questions already published keep this objective.
          </p>
        )}
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" isPending={save.isPending}>
            {save.isPending
              ? 'Saving…'
              : objective === undefined
                ? 'Add objective'
                : 'Save changes'}
          </Button>
        </DialogActions>
      </Form>
    </>
  );
}
