import { DownloadSimpleIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { ProgressBar } from '../../design-system/components/Charts.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { CourseCover } from './CourseCover.tsx';
import { myCertificatePdfUrl, myCoursesQuery } from './api.ts';
import styles from './Learning.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function MyCoursesPage() {
  const courses = useQuery(myCoursesQuery());

  return (
    <div className={styles.page}>
      <PageHeader
        title="My courses"
        description="Courses you are enrolled in, your progress and your certificates. Work through them at your own pace."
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
            <Link to="/learner/catalogue">Browse courses</Link> to enrol, or wait for an Admin to
            enrol you.
          </p>
        </div>
      )}

      {courses.data !== undefined && courses.data.items.length > 0 && (
        <ul className={styles.courseGrid}>
          {courses.data.items.map((course) => (
            <li key={course.id} className={styles.courseCard}>
              <CourseCover code={course.code} />
              <div className={styles.cardBody}>
                <h2 className={styles.courseTitle}>
                  <Link to={course.id} className={styles.cardLink}>
                    {course.title}
                  </Link>
                </h2>
                <p className={styles.code}>
                  {course.code} · Assigned {dateFormat.format(new Date(course.enrolledAt))}
                </p>
                {course.summary !== '' && <p className={styles.cardSummary}>{course.summary}</p>}
                {course.progress.percent !== null && (
                  <div className={styles.cardProgress}>
                    <span className={styles.meta} id={`progress-${course.id}`}>
                      Progress {course.progress.percent}% · {course.progress.done} of{' '}
                      {course.progress.total} done
                    </span>
                    <ProgressBar
                      value={course.progress.percent}
                      labelledBy={`progress-${course.id}`}
                    />
                  </div>
                )}
                <p className={styles.meta}>
                  {course.openAssessments === 0
                    ? 'No assessments to take right now'
                    : course.openAssessments === 1
                      ? '1 assessment to take'
                      : `${String(course.openAssessments)} assessments to take`}
                </p>
                <div className={styles.cardStatus}>
                  {course.status === 'DEACTIVATED' && (
                    <StatusLabel tone="neutral">Read-only</StatusLabel>
                  )}
                  {course.certificate?.status === 'ISSUED' && (
                    <>
                      <StatusLabel tone="success">Certificate issued</StatusLabel>
                      <a
                        className={styles.action}
                        href={myCertificatePdfUrl(course.certificate.id)}
                        download
                      >
                        <DownloadSimpleIcon aria-hidden="true" size={16} weight="bold" />
                        Download certificate
                        <span className="visually-hidden"> for {course.title}</span>
                      </a>
                    </>
                  )}
                  {course.certificate?.status === 'REVOKED' && (
                    <StatusLabel tone="neutral">Certificate revoked</StatusLabel>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {courses.data !== undefined && courses.data.suggestions.length > 0 && (
        <section aria-labelledby="suggested-heading">
          <h2 id="suggested-heading" className={styles.sectionTitle}>
            Recommended next courses
          </h2>
          <p className={styles.muted}>
            Suggested by AI from your results when you finished a course. Not checked by an
            administrator.
          </p>
          <ul className={styles.courseGrid}>
            {courses.data.suggestions.map((course) => (
              <li key={course.courseId} className={styles.courseCard}>
                <CourseCover code={course.code} />
                <div className={styles.cardBody}>
                  <h3 className={styles.courseTitle}>
                    <Link
                      to={`/learner/catalogue#course-${course.code}`}
                      className={styles.cardLink}
                    >
                      {course.title}
                    </Link>
                  </h3>
                  <p className={styles.code}>{course.code}</p>
                  <p className={styles.cardSummary}>{course.reason}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
