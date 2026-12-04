import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { myCoursesQuery } from './api.ts';
import styles from './Learning.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function MyCoursesPage() {
  const courses = useQuery(myCoursesQuery());

  return (
    <div className={styles.page}>
      <PageHeader
        title="My courses"
        description="Courses assigned to you. Work through them at your own pace."
      />

      {courses.isPending && (
        <p role="status" className={styles.muted}>
          Loading your courses…
        </p>
      )}

      {courses.isError && (
        <Banner
          tone="danger"
          title="Your courses could not be loaded"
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

      {courses.data?.items.length === 0 && (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>No courses yet</p>
          <p className={styles.muted}>
            When an Admin assigns a course to you, it will appear here.
          </p>
        </div>
      )}

      {courses.data !== undefined && courses.data.items.length > 0 && (
        <ul className={styles.courseList}>
          {courses.data.items.map((course) => (
            <li key={course.id} className={styles.courseCard}>
              <h2 className={styles.courseTitle}>
                <Link to={course.id}>{course.title}</Link>
              </h2>
              <p className={styles.code}>
                {course.code} · Assigned {dateFormat.format(new Date(course.enrolledAt))}
              </p>
              {course.summary !== '' && <p className={styles.muted}>{course.summary}</p>}
              {course.status === 'DEACTIVATED' && (
                <StatusLabel tone="neutral">Read-only</StatusLabel>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
