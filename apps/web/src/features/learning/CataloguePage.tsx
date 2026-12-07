import type { CatalogueCourse } from '@elearning/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { catalogueQuery, enrolInCourse } from './api.ts';
import { CourseCover } from './CourseCover.tsx';
import styles from './Learning.module.css';

function CatalogueCard({ course }: { course: CatalogueCourse }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const enrol = useMutation({
    mutationFn: () => enrolInCourse(course.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['learner'] });
      void navigate(`/learner/courses/${course.id}`);
    },
  });
  const topicCount = course.modules.reduce((n, m) => n + m.topics.length, 0);

  return (
    <li className={styles.courseCard} id={`course-${course.code}`}>
      <CourseCover code={course.code} />
      <div className={styles.cardBody}>
        <h2 className={styles.courseTitle}>{course.title}</h2>
        <p className={styles.code}>
          {course.code} · {course.modules.length}{' '}
          {course.modules.length === 1 ? 'module' : 'modules'}, {topicCount}{' '}
          {topicCount === 1 ? 'topic' : 'topics'}
        </p>
        {course.summary !== '' && <p className={styles.cardSummary}>{course.summary}</p>}
        {(course.description !== '' || course.modules.length > 0) && (
          <details className={styles.outline}>
            <summary>
              What’s inside<span className="visually-hidden"> {course.title}</span>
            </summary>
            {course.description !== '' && (
              <p className={styles.description}>{course.description}</p>
            )}
            <ol className={styles.outlineModules}>
              {course.modules.map((m, i) => (
                <li key={`${String(i)}-${m.title}`}>
                  {m.title}
                  {m.topics.length > 0 && (
                    <ul className={styles.outlineTopics}>
                      {m.topics.map((t, j) => (
                        <li key={`${String(j)}-${t}`}>{t}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          </details>
        )}
        {enrol.isError && <Banner tone="danger">{enrol.error.message}</Banner>}
        <div className={styles.cardStatus}>
          {course.enrolment === 'WITHDRAWN' && (
            <p className={styles.muted}>
              You were withdrawn from this course. Enrol again to pick up where you left off.
            </p>
          )}
          {(course.enrolment === 'NONE' || course.enrolment === 'WITHDRAWN') && (
            <Button
              isPending={enrol.isPending}
              onPress={() => {
                enrol.mutate();
              }}
            >
              {enrol.isPending
                ? 'Enrolling…'
                : course.enrolment === 'WITHDRAWN'
                  ? 'Enrol again'
                  : 'Enrol'}
              <span className="visually-hidden"> in {course.title}</span>
            </Button>
          )}
          {(course.enrolment === 'ACTIVE' || course.enrolment === 'COMPLETED') && (
            <>
              <StatusLabel tone="success">Enrolled</StatusLabel>
              <Link className={styles.action} to={`/learner/courses/${course.id}`}>
                Open course<span className="visually-hidden"> {course.title}</span>
              </Link>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

/** D-26 revised: every published course; a learner can enrol themselves. */
export function CataloguePage() {
  const catalogue = useQuery(catalogueQuery());
  // A suggested course links here as #course-CODE: show its card once the list is in.
  const { hash } = useLocation();
  const loaded = catalogue.data !== undefined;
  useEffect(() => {
    if (loaded && hash !== '')
      document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
  }, [loaded, hash]);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Browse courses"
        description="Every course open for enrolment. Enrol to start learning at your own pace."
      />

      {catalogue.isPending && (
        <p role="status" className={styles.muted}>
          Loading courses…
        </p>
      )}

      {catalogue.isError && (
        <Banner
          tone="danger"
          title="Courses could not be loaded"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void catalogue.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {catalogue.error.message}
        </Banner>
      )}

      {catalogue.data?.items.length === 0 && (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>No courses yet</p>
          <p className={styles.muted}>Courses appear here once an Admin publishes them.</p>
        </div>
      )}

      {catalogue.data !== undefined && catalogue.data.items.length > 0 && (
        <ul className={styles.courseGrid}>
          {catalogue.data.items.map((course) => (
            <CatalogueCard key={course.id} course={course} />
          ))}
        </ul>
      )}
    </div>
  );
}
