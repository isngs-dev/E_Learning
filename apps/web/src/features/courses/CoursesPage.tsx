import { CourseListQuerySchema, CourseStatusSchema } from '@elearning/contracts';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import styles from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { Pagination } from '../../design-system/components/Pagination.tsx';
import { Select } from '../../design-system/components/Select.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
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

type SortField = 'title' | 'code' | 'updatedAt';

export function CoursesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const parsed = CourseListQuerySchema.safeParse(Object.fromEntries(searchParams));
  const query = parsed.success ? parsed.data : CourseListQuerySchema.parse({});
  const courses = useQuery(coursesQuery(query));
  const [searchText, setSearchText] = useState(query.search ?? '');
  const [createOpen, setCreateOpen] = useState(false);

  function updateQuery(changes: Record<string, string | undefined>, resetPage = true) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      for (const [key, value] of Object.entries(changes)) {
        if (value === undefined || value === '' || value === 'all') next.delete(key);
        else next.set(key, value);
      }
      if (resetPage) next.delete('page');
      return next;
    });
  }

  useEffect(() => {
    if (searchText.trim() === (query.search ?? '')) return;
    const timer = setTimeout(() => {
      updateQuery({ search: searchText.trim() });
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  });

  function sortHeader(field: SortField, label: string) {
    const active = query.sort === field;
    const ascending = query.direction === 'asc';
    return (
      <th scope="col" aria-sort={active ? (ascending ? 'ascending' : 'descending') : undefined}>
        <button
          type="button"
          className={styles.sortButton}
          onClick={() => {
            updateQuery({ sort: field, direction: active && ascending ? 'desc' : 'asc' });
          }}
        >
          {label}
          {active &&
            (ascending ? (
              <ArrowUpIcon aria-hidden="true" size={14} weight="bold" />
            ) : (
              <ArrowDownIcon aria-hidden="true" size={14} weight="bold" />
            ))}
        </button>
      </th>
    );
  }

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
                  {sortHeader('title', 'Course')}
                  {sortHeader('code', 'Code')}
                  <th scope="col">Status</th>
                  <th scope="col">Modules</th>
                  {sortHeader('updatedAt', 'Last changed')}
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
