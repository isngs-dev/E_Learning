import { useQuery } from '@tanstack/react-query';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { ChartGrid, ComparisonChart, toNumber } from '../../design-system/components/Charts.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { orDash, pointsText, STRENGTH } from '../performance/labels.ts';
import { myResultsQuery } from './api.ts';
import styles from './Learning.module.css';

/**
 * S8.2: the learner's own before/after figures and objective strengths, from results already
 * shown to them. Hidden until there is at least one result.
 */
export function MyResults({ courseId }: { courseId: string }) {
  const results = useQuery(myResultsQuery(courseId));

  if (results.isPending) return null;
  if (results.isError) {
    return (
      <Banner
        tone="danger"
        actions={
          <Button
            variant="secondary"
            onPress={() => {
              void results.refetch();
            }}
          >
            Try again
          </Button>
        }
      >
        Your results could not be loaded. {results.error.message}
      </Banner>
    );
  }

  const comparisons = results.data.comparisons.filter((c) => c.pre !== null || c.post !== null);
  const objectives = results.data.objectives.filter((o) => o.pre !== null || o.post !== null);
  if (comparisons.length === 0 && objectives.length === 0) return null;

  return (
    <section className={styles.resultsPanel} aria-labelledby="results-heading">
      <h2 id="results-heading" className={styles.panelTitle}>
        Your results
      </h2>
      <ChartGrid>
        {comparisons.length > 0 && (
          <ComparisonChart
            title="Before and after"
            note="Your latest result before and after each part. The table below has the figures."
            preLabel="Before"
            postLabel="After"
            rows={comparisons.map((c) => ({
              key: c.moduleId ?? 'course',
              label: c.moduleId === null ? 'Whole course' : c.title,
              pre: toNumber(c.pre),
              post: toNumber(c.post),
            }))}
          />
        )}
        {objectives.length > 0 && (
          <ComparisonChart
            title="Learning objectives"
            note="Strong from 80%, needs work below 60% after the modules."
            preLabel="Before"
            postLabel="After"
            rows={objectives.map((o) => ({
              key: o.objectiveId,
              label: o.statement,
              pre: toNumber(o.pre?.percentage),
              post: toNumber(o.post?.percentage),
            }))}
          />
        )}
      </ChartGrid>
      {comparisons.length > 0 && (
        <div className={list.tableWrap} role="region" aria-labelledby="change-caption" tabIndex={0}>
          <table className={list.table}>
            <caption id="change-caption" className={styles.meta}>
              Before and after: your latest result in each assessment
            </caption>
            <thead>
              <tr>
                <th scope="col">Part</th>
                <th scope="col">Before</th>
                <th scope="col">After</th>
                <th scope="col">Change</th>
              </tr>
            </thead>
            <tbody>
              {comparisons.map((c) => (
                <tr key={c.moduleId ?? 'course'}>
                  <th scope="row">{c.moduleId === null ? 'Whole course' : c.title}</th>
                  <td>{orDash(c.pre)}</td>
                  <td>{orDash(c.post)}</td>
                  <td>{pointsText(c.change)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {objectives.length > 0 && (
        <div
          className={list.tableWrap}
          role="region"
          aria-labelledby="objectives-caption"
          tabIndex={0}
        >
          <table className={list.table}>
            <caption id="objectives-caption" className={styles.meta}>
              Learning objectives: strong from 80%, needs work below 60% after the modules
            </caption>
            <thead>
              <tr>
                <th scope="col">Objective</th>
                <th scope="col">Before</th>
                <th scope="col">After</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {objectives.map((o) => (
                <tr key={o.objectiveId}>
                  <th scope="row">{o.statement}</th>
                  <td>{orDash(o.pre?.percentage ?? null)}</td>
                  <td>{orDash(o.post?.percentage ?? null)}</td>
                  <td>
                    {o.strength === null ? (
                      '—'
                    ) : (
                      <StatusLabel tone={STRENGTH[o.strength].tone}>
                        {o.strength === 'STRONG' ? 'Strength' : 'Needs work'}
                      </StatusLabel>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className={styles.muted}>A dash means there is no result for it yet.</p>
    </section>
  );
}
