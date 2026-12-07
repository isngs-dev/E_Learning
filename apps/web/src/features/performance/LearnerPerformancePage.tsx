import type { LearnerPerformance } from '@elearning/contracts';
import { ArrowLeftIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { ComparisonChart, PercentChart, toNumber } from '../../design-system/components/Charts.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { ApiError } from '../../lib/api-client.ts';
import { ruleText, STAGE_LABELS } from '../assessments/labels.ts';
import editor from '../courses/CourseEditor.module.css';
import { ENROLMENT_STATUS } from '../enrolments/labels.ts';
import { AiAnalysisSection } from './AiAnalysisSection.tsx';
import { CertificateSection } from './CertificateSection.tsx';
import { learnerPerformanceQuery } from './api.ts';
import { metText, orDash, pointsText, STRENGTH } from './labels.ts';
import styles from './Performance.module.css';

function Table({
  id,
  caption,
  headings,
  children,
}: {
  id: string;
  caption: string;
  headings: string[];
  children: ReactNode;
}) {
  return (
    <div className={list.tableWrap} role="region" aria-labelledby={id} tabIndex={0}>
      <table className={list.table}>
        <caption id={id} className="visually-hidden">
          {caption}
        </caption>
        <thead>
          <tr>
            {headings.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const progressText = (p: LearnerPerformance['progress']) =>
  p.percent === null
    ? 'Nothing to do yet'
    : `${String(p.percent)}% · ${String(p.done)} of ${String(p.total)} done`;

const scoreText = (s: { marks: number; maxMarks: number; percentage: string } | null) =>
  s === null ? '—' : `${s.percentage}% (${String(s.marks)} of ${String(s.maxMarks)})`;

export function LearnerPerformancePage() {
  const { courseId = '', enrolmentId = '' } = useParams();
  const performance = useQuery(learnerPerformanceQuery(enrolmentId));
  const back = `/admin/courses/${courseId}/performance`;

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
        <PageHeader title="Learner performance" />
        <Banner
          tone="danger"
          actions={
            missing ? (
              <Link to={back}>Back to course performance</Link>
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
          {missing ? 'This enrolment does not exist.' : performance.error.message}
        </Banner>
      </div>
    );
  }

  const data = performance.data;
  const status = ENROLMENT_STATUS[data.enrolmentStatus];
  return (
    <div className={list.page}>
      <Link to={back} className={editor.back}>
        <ArrowLeftIcon aria-hidden="true" size={16} weight="bold" />
        Performance: {data.course.title}
      </Link>
      <PageHeader
        title={data.learner.name}
        description={[data.learner.email, data.course.title, data.batch?.name]
          .filter((part) => part !== undefined)
          .join(' · ')}
      />
      <p>
        <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
      </p>

      <section aria-labelledby="progress-heading" className={styles.section}>
        <h2 id="progress-heading" className={styles.sectionTitle}>
          Progress
        </h2>
        <dl className={styles.figures}>
          <div>
            <dt>Course</dt>
            <dd>{progressText(data.progress)}</dd>
          </div>
          {data.modules.map((m) => (
            <div key={m.id}>
              <dt>{m.title}</dt>
              <dd>{progressText(m.progress)}</dd>
            </div>
          ))}
        </dl>
        <PercentChart
          title="Progress by part"
          note="Required materials the learner marked as completed, and assessments they submitted."
          rows={[
            { key: 'course', label: 'Whole course', value: data.progress.percent },
            ...data.modules.map((m) => ({ key: m.id, label: m.title, value: m.progress.percent })),
          ]}
        />
      </section>

      <section aria-labelledby="change-heading" className={styles.section}>
        <h2 id="change-heading" className={styles.sectionTitle}>
          Pre- and post-assessment
        </h2>
        <ComparisonChart
          title="Scores before and after"
          note="The table below has the figures and the change in points."
          rows={data.comparisons.map((c) => ({
            key: c.moduleId ?? 'course',
            label: c.moduleId === null ? 'Whole course' : c.title,
            pre: toNumber(c.pre),
            post: toNumber(c.post),
          }))}
        />
        <Table
          id="change-caption"
          caption="Pre- and post-assessment scores and the change in points"
          headings={['Scope', 'Pre', 'Post', 'Change']}
        >
          {data.comparisons.map((c) => (
            <tr key={c.moduleId ?? 'course'}>
              <td>{c.moduleId === null ? 'Whole course' : c.title}</td>
              <td>{orDash(c.pre)}</td>
              <td>{orDash(c.post)}</td>
              <td>{pointsText(c.change)}</td>
            </tr>
          ))}
        </Table>
        <p className={styles.note}>The latest graded attempt of each assessment counts.</p>
      </section>

      <section aria-labelledby="results-heading" className={styles.section}>
        <h2 id="results-heading" className={styles.sectionTitle}>
          Results
        </h2>
        {data.results.length === 0 ? (
          <p className={styles.note}>No graded results yet.</p>
        ) : (
          <Table
            id="results-caption"
            caption="Latest graded result of each assessment"
            headings={['Assessment', 'Attempt', 'Score', 'Result']}
          >
            {data.results.map((r) => (
              <tr key={r.assessmentId}>
                <td>
                  <span className={list.name}>{r.title}</span>
                  <span className={list.email}>{STAGE_LABELS[r.stage]}</span>
                </td>
                <td>{r.attemptNo}</td>
                <td>
                  {r.percentage}% ({r.marks} of {r.maxMarks})
                </td>
                <td>
                  <StatusLabel tone={r.passed ? 'success' : 'danger'}>
                    {r.passed ? 'Passed' : 'Not passed'}
                  </StatusLabel>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </section>

      {data.objectives.length > 0 && (
        <section aria-labelledby="objectives-heading" className={styles.section}>
          <h2 id="objectives-heading" className={styles.sectionTitle}>
            Objectives
          </h2>
          <ComparisonChart
            title="Objective scores"
            note="Score per learning objective before and after. The table below has the marks."
            rows={data.objectives.map((o) => ({
              key: o.objectiveId,
              label: o.statement,
              pre: toNumber(o.pre?.percentage),
              post: toNumber(o.post?.percentage),
            }))}
          />
          <Table
            id="objectives-caption"
            caption="Score per learning objective before and after, and whether it is a strong or weak area"
            headings={['Objective', 'Pre', 'Post', 'Area']}
          >
            {data.objectives.map((o) => (
              <tr key={o.objectiveId}>
                <td>{o.statement}</td>
                <td>{scoreText(o.pre)}</td>
                <td>{scoreText(o.post)}</td>
                <td>
                  {o.strength === null ? (
                    '—'
                  ) : (
                    <StatusLabel tone={STRENGTH[o.strength].tone}>
                      {STRENGTH[o.strength].label}
                    </StatusLabel>
                  )}
                </td>
              </tr>
            ))}
          </Table>
          <p className={styles.note}>
            From post-assessment questions mapped to each objective: strong at 80% or more, weak
            below 60%.
          </p>
        </section>
      )}

      {data.benchmarks.length > 0 && (
        <section aria-labelledby="learner-benchmarks-heading" className={styles.section}>
          <h2 id="learner-benchmarks-heading" className={styles.sectionTitle}>
            Benchmarks and KRAs
          </h2>
          <Table
            id="learner-benchmarks-caption"
            caption="Benchmarks and KRAs for this learner"
            headings={['Name', 'Rule', 'Value', 'Status']}
          >
            {data.benchmarks.map((b) => {
              const met = metText(b.met);
              return (
                <tr key={b.benchmarkId}>
                  <td>
                    <span className={list.name}>{b.name}</span>
                    {b.isKra && <span className={list.email}>KRA</span>}
                  </td>
                  <td>{ruleText(b)}</td>
                  <td>{b.metric === 'IMPROVEMENT' ? pointsText(b.value) : orDash(b.value)}</td>
                  <td>
                    <StatusLabel tone={met.tone}>{met.label}</StatusLabel>
                  </td>
                </tr>
              );
            })}
          </Table>
        </section>
      )}

      <CertificateSection enrolmentId={data.enrolmentId} />
      <AiAnalysisSection enrolmentId={data.enrolmentId} hasResults={data.results.length > 0} />
    </div>
  );
}
