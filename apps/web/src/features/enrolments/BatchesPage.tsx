import type { Batch } from '@elearning/contracts';
import { PlusIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Link } from 'react-router';
import { ActionMenu } from '../../design-system/components/ActionMenu.tsx';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import styles from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues } from '../../lib/api-client.ts';
import { BATCHES_KEY, batchesQuery, createBatch, setBatchArchived, updateBatch } from './api.ts';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

type Editing = { mode: 'create' } | { mode: 'edit'; batch: Batch } | null;

export function BatchesPage() {
  const queryClient = useQueryClient();
  const batches = useQuery(batchesQuery());
  const [editing, setEditing] = useState<Editing>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const archive = useMutation({
    mutationFn: ({ batch, archived }: { batch: Batch; archived: boolean }) =>
      setBatchArchived(batch.id, archived),
    onSuccess: (batch) => {
      setNotice({
        tone: 'success',
        text:
          batch.status === 'ARCHIVED'
            ? `${batch.name} is archived. It stays on existing enrolments but can’t be chosen for new ones.`
            : `${batch.name} is active again.`,
      });
      void queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
    },
    onError: (error) => {
      setNotice({ tone: 'danger', text: error.message });
    },
  });

  const items = batches.data?.items;
  return (
    <div className={styles.page}>
      <PageHeader
        title="Batches"
        description="Group learners into named cohorts, such as an intake, for batch reports."
        actions={
          <Button
            onPress={() => {
              setNotice(null);
              setEditing({ mode: 'create' });
            }}
          >
            <PlusIcon aria-hidden="true" size={18} weight="bold" />
            New batch
          </Button>
        }
      />

      {notice !== null && <Banner tone={notice.tone}>{notice.text}</Banner>}

      {batches.isError && (
        <Banner
          tone="danger"
          title="Batches could not be loaded"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void batches.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {batches.error.message}
        </Banner>
      )}

      {batches.isPending && (
        <p role="status" className={styles.loading}>
          Loading batches…
        </p>
      )}

      {items?.length === 0 && (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>No batches yet</p>
          <p className={styles.dialogText}>
            Batches are optional. Create one to group learners as you enrol them.
          </p>
        </div>
      )}

      {items !== undefined && items.length > 0 && (
        <div
          className={styles.tableWrap}
          role="region"
          aria-labelledby="batches-caption"
          tabIndex={0}
          aria-busy={batches.isFetching}
        >
          <table className={styles.table}>
            <caption id="batches-caption" className="visually-hidden">
              Batches
            </caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Enrolments</th>
                <th scope="col">Status</th>
                <th scope="col">Created</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((batch) => (
                <tr key={batch.id}>
                  <td>
                    <span className={styles.name}>{batch.name}</span>
                    {batch.description !== '' && (
                      <span className={styles.email}>{batch.description}</span>
                    )}
                  </td>
                  <td>
                    <Link
                      to={`/admin/enrolments?batchId=${batch.id}`}
                      aria-label={`${String(batch.enrolmentCount)} enrolments in ${batch.name}`}
                    >
                      {batch.enrolmentCount}
                    </Link>
                  </td>
                  <td>
                    <StatusLabel tone={batch.status === 'ACTIVE' ? 'success' : 'neutral'}>
                      {batch.status === 'ACTIVE' ? 'Active' : 'Archived'}
                    </StatusLabel>
                  </td>
                  <td className={styles.date}>{dateFormat.format(new Date(batch.createdAt))}</td>
                  <td className={styles.actionsCell}>
                    <ActionMenu
                      label={`Actions for ${batch.name}`}
                      actions={[
                        {
                          id: 'edit',
                          label: 'Edit',
                          onAction: () => {
                            setNotice(null);
                            setEditing({ mode: 'edit', batch });
                          },
                        },
                        batch.status === 'ACTIVE'
                          ? {
                              id: 'archive',
                              label: 'Archive',
                              onAction: () => {
                                setNotice(null);
                                archive.mutate({ batch, archived: true });
                              },
                            }
                          : {
                              id: 'reactivate',
                              label: 'Reactivate',
                              onAction: () => {
                                setNotice(null);
                                archive.mutate({ batch, archived: false });
                              },
                            },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        title={editing?.mode === 'edit' ? 'Edit batch' : 'New batch'}
        isOpen={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        {editing !== null && (
          <BatchForm
            batch={editing.mode === 'edit' ? editing.batch : undefined}
            onSaved={(batch) => {
              setNotice({
                tone: 'success',
                text: editing.mode === 'edit' ? `${batch.name} saved.` : `${batch.name} created.`,
              });
              setEditing(null);
              void queryClient.invalidateQueries({ queryKey: BATCHES_KEY });
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function BatchForm({ batch, onSaved }: { batch?: Batch | undefined; onSaved: (b: Batch) => void }) {
  const save = useMutation({
    mutationFn: (values: Record<string, string>) => {
      const body = { name: values.name ?? '', description: values.description ?? '' };
      return batch === undefined ? createBatch(body) : updateBatch(batch.id, body);
    },
    onSuccess: onSaved,
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  return (
    <>
      {save.isError && Object.keys(fieldErrors).length === 0 && (
        <Banner tone="danger">{save.error.message}</Banner>
      )}
      <Form
        className={cx(styles.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(formValues(event.currentTarget));
        }}
      >
        <TextField
          label="Name"
          name="name"
          description="For example, March 2027 intake"
          defaultValue={batch?.name ?? ''}
          maxLength={120}
          isRequired
          autoFocus
        />
        <TextField
          label="Description"
          name="description"
          description="Optional"
          defaultValue={batch?.description ?? ''}
          maxLength={2000}
          multiline
        />
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" isPending={save.isPending}>
            {save.isPending ? 'Saving…' : batch === undefined ? 'Create batch' : 'Save changes'}
          </Button>
        </DialogActions>
      </Form>
    </>
  );
}
