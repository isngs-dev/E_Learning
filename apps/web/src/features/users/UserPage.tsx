import { EnrolmentListQuerySchema, type UserSummary } from '@elearning/contracts';
import { ArrowLeftIcon, PlusIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Link, useParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import listStyles from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { Pagination } from '../../design-system/components/Pagination.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues } from '../../lib/api-client.ts';
import { useListQuery } from '../../lib/list-query.ts';
import { enrolmentsQuery } from '../enrolments/api.ts';
import { EnrolDialog } from '../enrolments/EnrolDialog.tsx';
import { EnrolmentTable } from '../enrolments/EnrolmentTable.tsx';
import styles from '../enrolments/Enrolments.module.css';
import { renameUser, userQuery, USERS_KEY } from './api.ts';
import { ROLE_LABELS, STATUS_LABELS } from './labels.ts';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
interface Notice {
  tone: 'success' | 'danger';
  text: string;
}

export function UserPage() {
  const { userId = '' } = useParams();
  const queryClient = useQueryClient();
  const user = useQuery(userQuery(userId));
  const [renaming, setRenaming] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  if (user.isPending) {
    return (
      <p role="status" className={listStyles.loading}>
        Loading user…
      </p>
    );
  }
  if (user.isError) {
    return (
      <div className={listStyles.page}>
        <PageHeader title="User" />
        <Banner
          tone="danger"
          title="This user could not be loaded"
          actions={
            user.error instanceof ApiError && user.error.status === 404 ? (
              <Link to="/admin/users">Back to users</Link>
            ) : (
              <Button
                variant="secondary"
                onPress={() => {
                  void user.refetch();
                }}
              >
                Try again
              </Button>
            )
          }
        >
          {user.error.message}
        </Banner>
      </div>
    );
  }

  const data = user.data;
  const status = STATUS_LABELS[data.status];
  return (
    <div className={listStyles.page}>
      <Link to="/admin/users" className={styles.back}>
        <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
        Users
      </Link>
      <PageHeader
        title={data.name}
        description={data.email}
        actions={
          <Button
            variant="secondary"
            onPress={() => {
              setNotice(null);
              setRenaming(true);
            }}
          >
            Edit name
          </Button>
        }
      />

      {notice !== null && <Banner tone={notice.tone}>{notice.text}</Banner>}

      <dl className={styles.detail}>
        <dt>Role</dt>
        <dd>{ROLE_LABELS[data.role]}</dd>
        <dt>Status</dt>
        <dd>
          <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
        </dd>
        <dt>Last signed in</dt>
        <dd>
          {data.lastSignInAt === null ? 'Never' : dateFormat.format(new Date(data.lastSignInAt))}
        </dd>
        <dt>Added</dt>
        <dd>{dateFormat.format(new Date(data.createdAt))}</dd>
      </dl>

      {data.role === 'LEARNER' && <LearnerCourses learner={data} onNotice={setNotice} />}

      <Dialog
        title="Edit name"
        isOpen={renaming}
        onOpenChange={(open) => {
          if (!open) setRenaming(false);
        }}
      >
        <RenameForm
          user={data}
          onSaved={(updated) => {
            queryClient.setQueryData(userQuery(updated.id).queryKey, updated);
            void queryClient.invalidateQueries({ queryKey: USERS_KEY });
            setNotice({ tone: 'success', text: `Name changed to ${updated.name}.` });
            setRenaming(false);
          }}
        />
      </Dialog>
    </div>
  );
}

function LearnerCourses({
  learner,
  onNotice,
}: {
  learner: UserSummary;
  onNotice: (notice: Notice) => void;
}) {
  const { query, updateQuery } = useListQuery(EnrolmentListQuerySchema);
  const enrolments = useQuery(enrolmentsQuery({ ...query, learnerId: learner.id }));
  const [assigning, setAssigning] = useState(false);
  const data = enrolments.data;
  const canAssign = learner.status !== 'DEACTIVATED';

  return (
    <section className={styles.section} aria-labelledby="learner-courses">
      <div className={styles.sectionHeader}>
        <h2 id="learner-courses" className={styles.sectionTitle}>
          Courses
        </h2>
        {canAssign && (
          <Button
            variant="secondary"
            onPress={() => {
              setAssigning(true);
            }}
          >
            <PlusIcon aria-hidden="true" size={18} weight="bold" />
            Assign course
          </Button>
        )}
      </div>
      {!canAssign && (
        <p className={styles.muted}>Reactivate this learner before assigning courses.</p>
      )}
      {enrolments.isError && <Banner tone="danger">{enrolments.error.message}</Banner>}
      {enrolments.isPending && (
        <p role="status" className={listStyles.loading}>
          Loading courses…
        </p>
      )}
      {data?.items.length === 0 && (
        <p className={styles.muted}>No courses assigned to {learner.name} yet.</p>
      )}
      {data !== undefined && data.items.length > 0 && (
        <>
          <EnrolmentTable
            items={data.items}
            caption={`Courses assigned to ${learner.name}`}
            showLearner={false}
            sort={query}
            onSort={updateQuery}
            busy={enrolments.isFetching}
            onNotice={onNotice}
          />
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            noun="courses"
            onPageChange={(page) => {
              updateQuery({ page: String(page) }, false);
            }}
          />
        </>
      )}
      <EnrolDialog
        isOpen={assigning}
        onOpenChange={setAssigning}
        learner={learner}
        onEnrolled={(text) => {
          onNotice({ tone: 'success', text });
        }}
      />
    </section>
  );
}

function RenameForm({ user, onSaved }: { user: UserSummary; onSaved: (u: UserSummary) => void }) {
  const save = useMutation({
    mutationFn: (name: string) => renameUser(user.id, name),
    onSuccess: onSaved,
  });
  const fieldErrors = save.error instanceof ApiError ? save.error.fieldErrors : {};
  return (
    <>
      {save.isError && Object.keys(fieldErrors).length === 0 && (
        <Banner tone="danger">{save.error.message}</Banner>
      )}
      <Form
        className={cx(listStyles.dialogForm)}
        validationErrors={fieldErrors}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(formValues(event.currentTarget).name ?? '');
        }}
      >
        <TextField
          label="Name"
          name="name"
          defaultValue={user.name}
          maxLength={120}
          isRequired
          autoFocus
        />
        <p className={listStyles.dialogText}>
          The email address can’t be changed. If it changes, deactivate this account and invite the
          new address.
        </p>
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" isPending={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save name'}
          </Button>
        </DialogActions>
      </Form>
    </>
  );
}
