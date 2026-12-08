import type { AiAnalysis, AiAnalysisStatus, AiFailure } from '@elearning/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Banner, type BannerTone } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { StatusLabel, type StatusTone } from '../../design-system/components/StatusLabel.tsx';
import { dateFormat } from '../assessments/labels.ts';
import editor from '../courses/CourseEditor.module.css';
import { aiAnalysesQuery, requestAiAnalysis, reviewAiAnalysis } from './api.ts';
import { InsightView } from './InsightView.tsx';
import styles from './Performance.module.css';

const STATUS: Record<AiAnalysisStatus, { label: string; tone: StatusTone }> = {
  PENDING: { label: 'Being prepared', tone: 'info' },
  PENDING_REVIEW: { label: 'Waiting for your review', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'neutral' },
  FAILED: { label: 'Failed', tone: 'danger' },
};

const FAILURE: Record<AiFailure, string> = {
  UNAVAILABLE: 'The AI service could not be reached. Try again later.',
  REFUSED: 'The AI service declined this request.',
  INVALID_OUTPUT: 'The AI reply was not in the expected format, so it was discarded.',
  BUDGET: 'This month’s AI budget was used up.',
  NOTHING_TO_ANALYSE: 'There were no graded results to analyse.',
};

const day = (iso: string | null) => (iso === null ? '' : dateFormat.format(new Date(iso)));

function Details({ analysis }: { analysis: AiAnalysis }) {
  const parts = [
    analysis.module !== null
      ? `Generated automatically when the learner finished ${analysis.module}, on ${day(analysis.requestedAt)}`
      : analysis.automatic
        ? `Generated automatically when the learner finished the course, on ${day(analysis.requestedAt)}`
        : `Requested ${analysis.requestedBy === null ? '' : `by ${analysis.requestedBy} `}on ${day(analysis.requestedAt)}`,
    ...(analysis.model === null ? [] : [analysis.model]),
    ...(analysis.costUsd === '0.0000' ? [] : [`estimated cost $${analysis.costUsd}`]),
  ];
  return <p className={styles.note}>{parts.join(' · ')}</p>;
}

/**
 * S7.1, S7.4: request an AI analysis of one learner and review it (D-05). Advisory only; the
 * learner sees an analysis once it is approved.
 */
export function AiAnalysisSection({
  enrolmentId,
  hasResults,
}: {
  enrolmentId: string;
  hasResults: boolean;
}) {
  const queryClient = useQueryClient();
  const query = aiAnalysesQuery(enrolmentId);
  const analyses = useQuery(query);
  const [notice, setNotice] = useState<{ tone: BannerTone; text: string } | null>(null);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: query.queryKey });
  };
  const request = useMutation({
    mutationFn: () => requestAiAnalysis(enrolmentId),
    onSuccess: () => {
      setNotice(null);
      refresh();
    },
    onError: (error) => {
      setNotice({ tone: 'danger', text: error.message });
    },
  });
  const review = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approve' | 'reject' }) =>
      reviewAiAnalysis(id, decision),
    onSuccess: (analysis) => {
      setNotice(
        analysis.status === 'APPROVED'
          ? { tone: 'success', text: 'Approved. The learner can now see it on their course page.' }
          : { tone: 'success', text: 'Rejected. The learner will not see it.' },
      );
      refresh();
    },
    onError: (error) => {
      setNotice({ tone: 'danger', text: error.message });
    },
  });

  let body;
  if (analyses.isPending) {
    body = <p role="status">Loading AI analyses…</p>;
  } else if (analyses.isError) {
    body = (
      <Banner
        tone="danger"
        actions={
          <Button
            variant="secondary"
            onPress={() => {
              void analyses.refetch();
            }}
          >
            Try again
          </Button>
        }
      >
        {analyses.error.message}
      </Banner>
    );
  } else {
    const { enabled, budget, items } = analyses.data;
    const [latest] = items;
    const visible = items.find((a) => a.status === 'APPROVED');
    const preparing = latest?.status === 'PENDING';
    const reason = !enabled
      ? 'AI analysis is switched off for this environment.'
      : !hasResults
        ? 'Available once the learner has a graded result.'
        : Number(budget.spentUsd) >= Number(budget.limitUsd)
          ? 'This month’s AI budget is used up.'
          : null;
    body = (
      <>
        <div className={styles.aiActions}>
          <Button
            isDisabled={reason !== null || preparing || request.isPending}
            onPress={() => {
              request.mutate();
            }}
          >
            {request.isPending
              ? 'Requesting…'
              : latest === undefined
                ? 'Generate AI analysis'
                : 'Generate a new analysis'}
          </Button>
          <span className={styles.note}>
            This month: ${budget.spentUsd} of ${budget.limitUsd} used
          </span>
        </div>
        {reason !== null && <p className={styles.note}>{reason}</p>}
        {latest === undefined ? (
          <p className={styles.note}>No analysis yet.</p>
        ) : (
          <article className={styles.aiCard} aria-labelledby="ai-latest-heading">
            <h3 id="ai-latest-heading" className={styles.insightHeading}>
              Latest analysis{' '}
              <StatusLabel tone={STATUS[latest.status].tone}>
                {STATUS[latest.status].label}
              </StatusLabel>
            </h3>
            <Details analysis={latest} />
            {latest.status === 'PENDING' && (
              <p role="status">Being prepared. This usually takes less than a minute.</p>
            )}
            {latest.status === 'FAILED' && latest.failure !== null && (
              <p>{FAILURE[latest.failure]}</p>
            )}
            {latest.insight !== null && latest.status !== 'REJECTED' && (
              <InsightView insight={latest.insight} />
            )}
            {latest.status === 'PENDING_REVIEW' && (
              <>
                <p className={styles.note}>
                  Approving shows this to the learner on their course page. Either decision is
                  final.
                </p>
                <div className={styles.aiActions}>
                  <Button
                    isDisabled={review.isPending}
                    onPress={() => {
                      review.mutate({ id: latest.id, decision: 'approve' });
                    }}
                  >
                    Approve
                  </Button>
                  <Button
                    variant="secondary"
                    isDisabled={review.isPending}
                    onPress={() => {
                      review.mutate({ id: latest.id, decision: 'reject' });
                    }}
                  >
                    Reject
                  </Button>
                </div>
              </>
            )}
            {(latest.status === 'APPROVED' || latest.status === 'REJECTED') && (
              <p className={styles.note}>
                {latest.automatic
                  ? 'Shown to the learner without review'
                  : latest.status === 'APPROVED'
                    ? 'Approved'
                    : 'Rejected'}
                {latest.reviewedBy === null ? '' : ` by ${latest.reviewedBy}`} on{' '}
                {day(latest.reviewedAt)}.{' '}
                {latest.status === 'APPROVED'
                  ? 'The learner can see it.'
                  : 'The learner does not see it.'}
              </p>
            )}
          </article>
        )}
        {visible !== undefined && visible.id !== latest?.id && (
          <p className={styles.note}>
            The learner currently sees the analysis approved on {day(visible.reviewedAt)}.
          </p>
        )}
      </>
    );
  }

  return (
    <section aria-labelledby="ai-heading" className={styles.section}>
      <h2 id="ai-heading" className={editor.sectionTitle}>
        AI analysis
      </h2>
      <p className={styles.note}>
        Strengths, areas to work on and study suggestions written by AI from this learner’s graded
        answers. Advisory only: it never changes marks, results or benchmarks. The learner sees an
        analysis only after you approve it.
      </p>
      {notice !== null && <Banner tone={notice.tone}>{notice.text}</Banner>}
      {body}
    </section>
  );
}
