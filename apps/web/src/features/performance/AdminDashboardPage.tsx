import {
  BooksIcon,
  CertificateIcon,
  ClipboardTextIcon,
  ExamIcon,
  UsersIcon,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import {
  ChangeChart,
  ChartGrid,
  ComparisonChart,
  PercentChart,
  RatioChart,
  SegmentBar,
  toNumber,
} from '../../design-system/components/Charts.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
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
        <h2 id="totals-heading" className={styles.sectionTitle}>
          Totals
        </h2>
        <dl className={styles.figures}>
          <div>
            <dt>
              <span className={styles.tileIcon}>
                <UsersIcon aria-hidden="true" size={18} />
              </span>
              Learners
            </dt>
            <dd className={styles.figure}>{d.learners.active}</dd>
            <dd className={styles.note}>
              {n(d.learners.invited)} invited · {n(d.learners.deactivated)} deactivated
            </dd>
            <dd>
              <SegmentBar
                label="Learners by status"
                segments={[
                  { label: 'Active', value: d.learners.active, pattern: 'solid' },
                  { label: 'Invited', value: d.learners.invited, pattern: 'dots' },
                  { label: 'Deactivated', value: d.learners.deactivated, pattern: 'muted' },
                ]}
              />
            </dd>
          </div>
          <div>
            <dt>
              <span className={styles.tileIcon}>
                <BooksIcon aria-hidden="true" size={18} />
              </span>
              Courses
            </dt>
            <dd className={styles.figure}>{d.courses.published}</dd>
            <dd className={styles.note}>
              published · {n(d.courses.draft)} draft · {n(d.courses.deactivated)} deactivated
            </dd>
            <dd>
              <SegmentBar
                label="Courses by status"
                segments={[
                  { label: 'Published', value: d.courses.published, pattern: 'solid' },
                  { label: 'Draft', value: d.courses.draft, pattern: 'dots' },
                  { label: 'Deactivated', value: d.courses.deactivated, pattern: 'muted' },
                ]}
              />
            </dd>
          </div>
          <div>
            <dt>
              <span className={styles.tileIcon}>
                <ClipboardTextIcon aria-hidden="true" size={18} />
              </span>
              Enrolments
            </dt>
            <dd className={styles.figure}>{d.enrolments.current}</dd>
            <dd className={styles.note}>current · {n(d.enrolments.withdrawn)} withdrawn</dd>
            <dd>
              <SegmentBar
                label="Enrolments by status"
                segments={[
                  { label: 'Current', value: d.enrolments.current, pattern: 'solid' },
                  { label: 'Withdrawn', value: d.enrolments.withdrawn, pattern: 'muted' },
                ]}
              />
            </dd>
          </div>
          <div>
            <dt>
              <span className={styles.tileIcon}>
                <CertificateIcon aria-hidden="true" size={18} />
              </span>
              Certificates
            </dt>
            <dd className={styles.figure}>{d.certificates.issued}</dd>
            <dd className={styles.note}>valid · {n(d.certificates.revoked)} revoked</dd>
            <dd>
              <SegmentBar
                label="Certificates by status"
                segments={[
                  { label: 'Valid', value: d.certificates.issued, pattern: 'solid' },
                  { label: 'Revoked', value: d.certificates.revoked, pattern: 'muted' },
                ]}
              />
            </dd>
          </div>
          <div>
            <dt>
              <span className={styles.tileIcon}>
                <ExamIcon aria-hidden="true" size={18} />
              </span>
              Waiting for grading
            </dt>
            <dd className={styles.figure}>{d.awaitingGrading}</dd>
            <dd className={styles.note}>
              <Link to="/admin/grading">Open grading</Link>
            </dd>
          </div>
        </dl>
      </section>

      {d.rows.length > 0 && (
        <section aria-labelledby="charts-heading" className={styles.section}>
          <h2 id="charts-heading" className={styles.sectionTitle}>
            Course results at a glance
          </h2>
          <ChartGrid>
            <ComparisonChart
              title="Course pre- and post-assessment"
              note="Average score of each course before and after. The Courses table below has the figures."
              rows={d.rows.map((r) => ({
                key: r.course.id,
                label: r.course.title,
                pre: toNumber(r.averagePre),
                post: toNumber(r.averagePost),
              }))}
            />
            <ChangeChart
              title="Learning gain"
              note="Average change from pre to post, in percentage points."
              rows={d.rows.map((r) => ({
                key: r.course.id,
                label: r.course.title,
                change: toNumber(r.averageChange),
              }))}
            />
            <RatioChart
              title="Passed the course post-assessment"
              note="Learners with a post-assessment result who passed it."
              unit="passed"
              rows={d.rows.map((r) => ({
                key: r.course.id,
                label: r.course.title,
                value: r.postPassed,
                total: r.postResults,
                emptyText: 'No results yet',
              }))}
            />
            <PercentChart
              title="Average progress"
              note="Required materials completed and assessments submitted, across enrolled learners."
              rows={d.rows.map((r) => ({
                key: r.course.id,
                label: r.course.title,
                value: toNumber(r.averageProgress),
              }))}
            />
            <RatioChart
              title="Certificates"
              note="Enrolled learners holding a valid certificate."
              unit="learners"
              rows={d.rows.map((r) => ({
                key: r.course.id,
                label: r.course.title,
                value: r.certificates,
                total: r.learners,
                emptyText: 'No learners yet',
              }))}
            />
          </ChartGrid>
        </section>
      )}

      <section aria-labelledby="courses-heading" className={styles.section}>
        <h2 id="courses-heading" className={styles.sectionTitle}>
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
