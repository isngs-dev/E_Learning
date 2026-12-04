import { CourseListQuerySchema, CourseStatusSchema } from '@elearning/contracts';
import { PlusIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import styles from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { Pagination } from '../../design-system/components/Pagination.tsx';
import { SortHeader } from '../../design-system/components/SortHeader.tsx';
import { Select } from '../../design-system/components/Select.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { useListQuery } from '../../lib/list-query.ts';
import { coursesQuery } from './api.ts';
import { CourseDetailsDialog } from './CourseDetailsDialog.tsx';
import { COURSE_STATUS } from './labels.ts';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const STATUS_FILTERS = [
  { id: 'all', label: 'All statuses' },
  ...CourseStatusSchema.options.map((status) => ({
    id: status,
    label: COURSE_STATUS[status].label,
  })),
] as const;

export function CoursesPage() {
  const navigate = useNavigate();
  const { query, updateQuery, searchText, setSearchText } = useListQuery(CourseListQuerySchema);
  const courses = useQuery(coursesQuery(query));
  const [createOpen, setCreateOpen] = useState(false);

  const hasFilters = query.search !== undefined || query.status !== undefined;
  const data = courses.data;

  return (
    <div className={styles.page}>
      <PageHeader
        title="Courses"
        description="Build courses from modules, topics and learning resources, then publish them."
        actions={
          <Button
            onPress={() => {
              setCreateOpen(true);
            }}
          >
            <PlusIcon aria-hidden="true" size={18} weight="bold" />
            New course
          </Button>
        }
      />

      <search className={styles.filters} aria-label="Filter courses">
        <TextField
          label="Search"
          description="Title or code"
          type="search"
          value={searchText}
          onChange={setSearchText}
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

      {courses.isError && (
        <Banner
          tone="danger"
          title="Courses could not be loaded"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void courses.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {courses.error.message}
        </Banner>
      )}

      {courses.isPending && (
        <p role="status" className={styles.loading}>
          Loading courses…
        </p>
      )}

      {data?.items.length === 0 && (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>
            {hasFilters ? 'No courses match these filters' : 'No courses yet'}
          </p>
          {hasFilters ? (
            <Button
              variant="secondary"
              onPress={() => {
                setSearchText('');
                updateQuery({ search: undefined, status: undefined });
              }}
            >
              Clear filters
            </Button>
          ) : (
            <p className={styles.dialogText}>Create a course to start adding modules and files.</p>
          )}
        </div>
      )}

      {data !== undefined && data.items.length > 0 && (
        <>
          <div
            className={styles.tableWrap}
            role="region"
            aria-labelledby="courses-caption"
            tabIndex={0}
            aria-busy={courses.isFetching}
          >
            <table className={styles.table}>
              <caption id="courses-caption" className="visually-hidden">
                Courses
              </caption>
              <thead>
                <tr>
                  <SortHeader label="Course" field="title" query={query} onSort={updateQuery} />
                  <SortHeader label="Code" field="code" query={query} onSort={updateQuery} />
                  <th scope="col">Status</th>
                  <th scope="col">Modules</th>
                  <SortHeader
                    label="Last changed"
                    field="updatedAt"
                    query={query}
                    onSort={updateQuery}
                  />
                </tr>
              </thead>
              <tbody>
                {data.items.map((course) => {
                  const status = COURSE_STATUS[course.status];
                  return (
                    <tr key={course.id}>
                      <td>
                        <Link to={course.id} className={styles.name}>
                          {course.title}
                        </Link>
                      </td>
                      <td>{course.code}</td>
                      <td>
                        <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
                      </td>
                      <td>{course.moduleCount}</td>
                      <td className={styles.date}>
                        {dateFormat.format(new Date(course.updatedAt))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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

      <CourseDetailsDialog
        isOpen={createOpen}
        onOpenChange={setCreateOpen}
        onSaved={(course) => {
          void navigate(course.id);
        }}
      />
    </div>
  );
}
