import { ArrowLeftIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import {
  ChangeChart,
  ChartGrid,
  ComparisonChart,
  RatioChart,
  toNumber,
} from '../../design-system/components/Charts.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { Select } from '../../design-system/components/Select.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { ApiError } from '../../lib/api-client.ts';
import { ruleText } from '../assessments/labels.ts';
import editor from '../courses/CourseEditor.module.css';
import { batchesQuery } from '../enrolments/api.ts';
import { coursePerformanceQuery } from './api.ts';
import { orDash, pointsText } from './labels.ts';
import styles from './Performance.module.css';

export function CoursePerformancePage() {
  const { courseId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const batchId = params.get('batchId') ?? undefined;
  const performance = useQuery(coursePerformanceQuery(courseId, batchId));
  const batches = useQuery(batchesQuery());

  if (performance.isPending) {
    return (
      <p role="status" className={list.loading}>
        Loading performance…
      </p>
    );
  }
  if (performance.isError) {
    const missing = performance.error instanceof ApiError && performance.error.status === 404;
    return (
      <div className={list.page}>
        <PageHeader title="Performance" />
        <Banner
          tone="danger"
          actions={
            missing ? (
              <Link to="/admin/courses">Back to courses</Link>
            ) : (
              <Button
                variant="secondary"
                onPress={() => {
                  void performance.refetch();
                }}
              >
                Try again
              </Button>
            )
          }
        >
          {missing ? 'This course does not exist.' : performance.error.message}
        </Banner>
      </div>
    );
  }

  const data = performance.data;
  const { summary } = data;
  const batchOptions = [
    { id: 'all', label: 'All batches' },
    ...(batches.data?.items ?? []).map((b) => ({ id: b.id, label: b.name })),
  ];

  return (
    <div className={list.page}>
      <Link to={`/admin/courses/${data.course.id}`} className={editor.back}>
        <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
        {data.course.title}
      </Link>
      <PageHeader
        title="Performance"
        description="Progress, results and benchmarks for learners currently enrolled. Figures use every graded result, including results not yet shown to learners."
      />

      <search className={list.filters} aria-label="Filter performance">
        <Select
          label="Batch"
          options={batchOptions}
          value={batchId ?? 'all'}
          onChange={(value) => {
            setParams(value === null || value === 'all' ? {} : { batchId: value });
          }}
        />
      </search>

      <section aria-labelledby="summary-heading" className={styles.section}>
        <h2 id="summary-heading" className={styles.sectionTitle}>
          Summary
        </h2>
        <dl className={styles.figures}>
          <div>
            <dt>Learners</dt>
            <dd className={styles.figure}>{summary.learners}</dd>
          </div>
          <div>
            <dt>Average progress</dt>
            <dd className={styles.figure}>{orDash(summary.averageProgress)}</dd>
          </div>
          <div>
            <dt>Average course pre-assessment</dt>
            <dd className={styles.figure}>{orDash(summary.averagePre)}</dd>
          </div>
          <div>
            <dt>Average course post-assessment</dt>
            <dd className={styles.figure}>{orDash(summary.averagePost)}</dd>
          </div>
          <div>
            <dt>Average change</dt>
            <dd className={styles.figure}>{pointsText(summary.averageChange)}</dd>
          </div>
          <div>
            <dt>Passed the course post-assessment</dt>
            <dd className={styles.figure}>
              {summary.postResults === 0
                ? '—'
                : `${String(summary.postPassed)} of ${String(summary.postResults)} with a result`}
            </dd>
          </div>
        </dl>
      </section>

      {data.rows.length > 0 && (
        <section aria-labelledby="charts-heading" className={styles.section}>
          <h2 id="charts-heading" className={styles.sectionTitle}>
            Results at a glance
          </h2>
          <ChartGrid>
            <ComparisonChart
              title="Course pre- and post-assessment by learner"
              note="The Learners table below has the figures."
              rows={data.rows.map((r) => ({
                key: r.enrolmentId,
                label: r.learner.name,
                pre: toNumber(r.pre),
                post: toNumber(r.post),
              }))}
            />
            <ChangeChart
              title="Learning gain by learner"
              note="Change from pre to post, in percentage points."
              rows={data.rows.map((r) => ({
                key: r.enrolmentId,
                label: r.learner.name,
                change: toNumber(r.change),
              }))}
            />
            {data.benchmarks.length > 0 && (
              <RatioChart
                title="Benchmark and KRA attainment"
                note="Learners who met each benchmark, of those measured. The Benchmarks table below has the rules."
                unit="met"
                rows={data.benchmarks.map((b) => ({
                  key: b.benchmarkId,
                  label: b.isKra ? `${b.name} (KRA)` : b.name,
                  value: b.met,
                  total: b.measured,
                  emptyText: 'Not measured yet',
                }))}
              />
            )}
          </ChartGrid>
        </section>
      )}

      {data.benchmarks.length > 0 && (
        <section aria-labelledby="benchmarks-heading" className={styles.section}>
          <h2 id="benchmarks-heading" className={styles.sectionTitle}>
            Benchmarks and KRAs
          </h2>
          <div
            className={list.tableWrap}
            role="region"
            aria-labelledby="benchmarks-caption"
            tabIndex={0}
          >
            <table className={list.table}>
              <caption id="benchmarks-caption" className="visually-hidden">
                Benchmarks and KRAs: how many learners met each
              </caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Rule</th>
                  <th scope="col">Met</th>
                </tr>
              </thead>
              <tbody>
                {data.benchmarks.map((b) => (
                  <tr key={b.benchmarkId}>
                    <td>
                      <span className={list.name}>{b.name}</span>
                      {b.isKra && <span className={list.email}>KRA</span>}
                    </td>
                    <td>{ruleText(b)}</td>
                    <td>
                      {b.met} of {b.measured} measured
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section aria-labelledby="learners-heading" className={styles.section}>
        <h2 id="learners-heading" className={styles.sectionTitle}>
          Learners
        </h2>
        {data.rows.length === 0 ? (
          <div className={list.empty}>
            <p className={list.emptyTitle}>No learners</p>
            <p>
              {batchId === undefined
                ? 'Nobody is enrolled on this course yet.'
                : 'Nobody in this batch is enrolled on this course.'}
            </p>
          </div>
        ) : (
          <div
            className={list.tableWrap}
            role="region"
            aria-labelledby="learners-caption"
            tabIndex={0}
            aria-busy={performance.isPlaceholderData}
          >
            <table className={list.table}>
              <caption id="learners-caption" className="visually-hidden">
                Learners: progress, course pre- and post-assessment, change and benchmarks
              </caption>
              <thead>
                <tr>
                  <th scope="col">Learner</th>
                  <th scope="col">Batch</th>
                  <th scope="col">Progress</th>
                  <th scope="col">Pre</th>
                  <th scope="col">Post</th>
                  <th scope="col">Change</th>
                  <th scope="col">Post result</th>
                  <th scope="col">Benchmarks met</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.enrolmentId}>
                    <td>
                      <Link
                        to={`/admin/courses/${data.course.id}/performance/${r.enrolmentId}`}
                        className={list.name}
                      >
                        {r.learner.name}
                      </Link>
                      <span className={list.email}>{r.learner.email}</span>
                    </td>
                    <td>{r.batch?.name ?? '—'}</td>
                    <td>{r.progress === null ? '—' : `${String(r.progress)}%`}</td>
                    <td>{orDash(r.pre)}</td>
                    <td>{orDash(r.post)}</td>
                    <td>{pointsText(r.change)}</td>
                    <td>
                      {r.postPassed === null ? (
                        '—'
                      ) : (
                        <StatusLabel tone={r.postPassed ? 'success' : 'danger'}>
                          {r.postPassed ? 'Passed' : 'Not passed'}
                        </StatusLabel>
                      )}
                    </td>
                    <td>
                      {r.benchmarksMeasured === 0
                        ? '—'
                        : `${String(r.benchmarksMet)} of ${String(r.benchmarksMeasured)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className={styles.note}>A dash means there is nothing to measure yet.</p>
      </section>
    </div>
  );
}
