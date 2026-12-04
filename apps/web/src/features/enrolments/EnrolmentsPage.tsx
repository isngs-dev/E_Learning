import { EnrolmentListQuerySchema, EnrolmentStatusSchema } from '@elearning/contracts';
import { PlusIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import styles from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { Pagination } from '../../design-system/components/Pagination.tsx';
import { Select } from '../../design-system/components/Select.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { useListQuery } from '../../lib/list-query.ts';
import { coursesQuery } from '../courses/api.ts';
import { batchesQuery, enrolmentsQuery } from './api.ts';
import { EnrolDialog } from './EnrolDialog.tsx';
import { EnrolmentTable } from './EnrolmentTable.tsx';
import { ENROLMENT_STATUS } from './labels.ts';

const STATUS_FILTERS = [
  { id: 'all', label: 'All statuses' },
  ...EnrolmentStatusSchema.options.map((s) => ({ id: s, label: ENROLMENT_STATUS[s].label })),
] as const;

export function EnrolmentsPage() {
  const { query, updateQuery, searchText, setSearchText } = useListQuery(EnrolmentListQuerySchema);
  const enrolments = useQuery(enrolmentsQuery(query));
  // ponytail: filter lists show the first 100 courses; add a searchable picker if that is not enough.
  const courses = useQuery(coursesQuery({ sort: 'title', direction: 'asc', pageSize: 100 }));
  const batches = useQuery(batchesQuery());
  const [enrolOpen, setEnrolOpen] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const courseFilters = [
    { id: 'all', label: 'All courses' },
    ...(courses.data?.items ?? []).map((c) => ({ id: c.id, label: c.title })),
  ];
  const batchFilters = [
    { id: 'all', label: 'All batches' },
    ...(batches.data?.items ?? []).map((b) => ({ id: b.id, label: b.name })),
  ];
  const hasFilters =
    query.search !== undefined ||
    query.courseId !== undefined ||
    query.batchId !== undefined ||
    query.status !== undefined ||
    query.learnerId !== undefined;
  const data = enrolments.data;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Enrolments"
        description="Assign learners to published courses and see who is enrolled where."
        actions={
          <Button
            onPress={() => {
              setNotice(null);
              setEnrolOpen(true);
            }}
          >
            <PlusIcon aria-hidden="true" size={18} weight="bold" />
            Enrol learners
          </Button>
        }
      />

      {notice !== null && <Banner tone={notice.tone}>{notice.text}</Banner>}

      <search className={styles.filters} aria-label="Filter enrolments">
        <TextField
          label="Search"
          description="Learner name or email address"
          type="search"
          value={searchText}
          onChange={setSearchText}
        />
        <Select
          label="Course"
          options={courseFilters}
          value={query.courseId ?? 'all'}
          onChange={(courseId) => {
            updateQuery({ courseId: courseId ?? undefined });
          }}
        />
        <Select
          label="Batch"
          options={batchFilters}
          value={query.batchId ?? 'all'}
          onChange={(batchId) => {
            updateQuery({ batchId: batchId ?? undefined });
          }}
        />
        <Select
          label="Status"
          options={STATUS_FILTERS}
          value={query.status ?? 'all'}
          onChange={(status) => {
            updateQuery({ status: status ?? undefined });
          }}
        />
      </search>

      {enrolments.isError && (
        <Banner
          tone="danger"
          title="Enrolments could not be loaded"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void enrolments.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {enrolments.error.message}
        </Banner>
      )}

      {enrolments.isPending && (
        <p role="status" className={styles.loading}>
          Loading enrolments…
        </p>
      )}

      {data?.items.length === 0 && (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>
            {hasFilters ? 'No enrolments match these filters' : 'No enrolments yet'}
          </p>
          {hasFilters ? (
            <Button
              variant="secondary"
              onPress={() => {
                setSearchText('');
                updateQuery({
                  search: undefined,
                  courseId: undefined,
                  batchId: undefined,
                  status: undefined,
                  learnerId: undefined,
                });
              }}
            >
              Clear filters
            </Button>
          ) : (
            <p className={styles.dialogText}>
              Enrol learners into a published course to see them here.
            </p>
          )}
        </div>
      )}

      {data !== undefined && data.items.length > 0 && (
        <>
          <EnrolmentTable
            items={data.items}
            caption="Enrolments"
            sort={query}
            onSort={updateQuery}
            busy={enrolments.isFetching}
            onNotice={setNotice}
          />
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            noun="enrolments"
            onPageChange={(page) => {
              updateQuery({ page: String(page) }, false);
            }}
          />
        </>
      )}

      <EnrolDialog
        isOpen={enrolOpen}
        onOpenChange={setEnrolOpen}
        courseId={query.courseId}
        onEnrolled={(text) => {
          setNotice({ tone: 'success', text });
        }}
      />
    </div>
  );
}
