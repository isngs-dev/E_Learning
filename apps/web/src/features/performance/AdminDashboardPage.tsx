import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import editor from '../courses/CourseEditor.module.css';
import { adminDashboardQuery } from './api.ts';
import { orDash, pointsText } from './labels.ts';
import styles from './Performance.module.css';

const n = (value: number) => String(value);

/** S8.1: one overview; each course row matches its course analytics page. */
export function AdminDashboardPage() {
  const dashboard = useQuery(adminDashboardQuery());

  if (dashboard.isPending) {
    return (
      <p role="status" className={list.loading}>
        Loading dashboard…
      </p>
    );
  }
  if (dashboard.isError) {
    return (
      <div className={list.page}>
        <PageHeader title="Dashboard" />
        <Banner
          tone="danger"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void dashboard.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {dashboard.error.message}
        </Banner>
      </div>
    );
  }

  const d = dashboard.data;
  return (
    <div className={list.page}>
      <PageHeader
        title="Dashboard"
        description="Learners, courses, results and certificates across the platform. Course figures count learners currently enrolled and every graded result."
      />

      <section aria-labelledby="totals-heading" className={styles.section}>
        <h2 id="totals-heading" className={editor.sectionTitle}>
          Totals
        </h2>
        <dl className={styles.figures}>
          <div>
            <dt>Learners</dt>
            <dd>{d.learners.active}</dd>
            <dd className={styles.note}>
              {n(d.learners.invited)} invited · {n(d.learners.deactivated)} deactivated
            </dd>
          </div>
          <div>
            <dt>Courses</dt>
            <dd>{d.courses.published}</dd>
            <dd className={styles.note}>
              published · {n(d.courses.draft)} draft · {n(d.courses.deactivated)} deactivated
            </dd>
          </div>
          <div>
            <dt>Enrolments</dt>
            <dd>{d.enrolments.current}</dd>
            <dd className={styles.note}>current · {n(d.enrolments.withdrawn)} withdrawn</dd>
          </div>
          <div>
            <dt>Certificates</dt>
            <dd>{d.certificates.issued}</dd>
            <dd className={styles.note}>valid · {n(d.certificates.revoked)} revoked</dd>
          </div>
          <div>
            <dt>Waiting for grading</dt>
            <dd>{d.awaitingGrading}</dd>
            <dd className={styles.note}>
              <Link to="/admin/grading">Open grading</Link>
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="courses-heading" className={styles.section}>
        <h2 id="courses-heading" className={editor.sectionTitle}>
          Courses
        </h2>
        {d.rows.length === 0 ? (
          <div className={list.empty}>
            <p className={list.emptyTitle}>No published courses</p>
            <p>Figures appear here once a course is published.</p>
          </div>
        ) : (
          <div
            className={list.tableWrap}
            role="region"
            aria-labelledby="courses-caption"
            tabIndex={0}
          >
            <table className={list.table}>
              <caption id="courses-caption" className="visually-hidden">
                Courses: learners, average progress, course pre- and post-assessment, change, post
                results and certificates
              </caption>
              <thead>
                <tr>
                  <th scope="col">Course</th>
                  <th scope="col">Learners</th>
                  <th scope="col">Average progress</th>
                  <th scope="col">Pre</th>
                  <th scope="col">Post</th>
                  <th scope="col">Change</th>
                  <th scope="col">Passed post</th>
                  <th scope="col">Certificates</th>
                </tr>
              </thead>
              <tbody>
                {d.rows.map((r) => (
                  <tr key={r.course.id}>
                    <td>
                      <Link to={`/admin/courses/${r.course.id}/performance`} className={list.name}>
                        {r.course.title}
                      </Link>
                      {r.course.status === 'DEACTIVATED' && (
                        <StatusLabel tone="neutral">Deactivated</StatusLabel>
                      )}
                    </td>
                    <td>{r.learners}</td>
                    <td>{orDash(r.averageProgress)}</td>
                    <td>{orDash(r.averagePre)}</td>
                    <td>{orDash(r.averagePost)}</td>
                    <td>{pointsText(r.averageChange)}</td>
                    <td>
                      {r.postResults === 0 ? '—' : `${n(r.postPassed)} of ${n(r.postResults)}`}
                    </td>
                    <td>{r.certificates}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={styles.note}>
          Open a course for batch and individual figures. A dash means there is nothing to measure
          yet.
        </p>
      </section>
    </div>
  );
}
