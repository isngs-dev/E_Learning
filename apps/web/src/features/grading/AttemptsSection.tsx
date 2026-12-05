import type { AssessmentAttemptsResponse } from '@elearning/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ActionMenu, type MenuAction } from '../../design-system/components/ActionMenu.tsx';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import styles from '../assessments/Assessments.module.css';
import editor from '../courses/CourseEditor.module.css';
import { resultText } from '../learning/labels.ts';
import { assessmentAttemptsQuery, grantAttempt, GRADING_KEY, releaseResult } from './api.ts';
import { ATTEMPT_STATUS, dateTime } from './labels.ts';

type Row = AssessmentAttemptsResponse['items'][number];

/** Attempts at one assessment, with grading, release and extra-attempt actions (S5.5). */
export function AttemptsSection({ assessmentId }: { assessmentId: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const attempts = useQuery(assessmentAttemptsQuery(assessmentId));
  const [granting, setGranting] = useState<Row | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: GRADING_KEY });
  };

  const release = useMutation({
    mutationFn: (row: Row) => releaseResult(row.id),
    onSuccess: (_, row) => {
      setNotice({ tone: 'success', text: `${row.learner.name} can now see their result.` });
      refresh();
    },
    onError: (error) => {
      setNotice({ tone: 'danger', text: error.message });
    },
  });

  const grant = useMutation({
    mutationFn: (row: Row) => grantAttempt(assessmentId, row.enrolmentId),
    onSuccess: (updated, row) => {
      queryClient.setQueryData(assessmentAttemptsQuery(assessmentId).queryKey, updated);
      setGranting(null);
      setNotice({ tone: 'success', text: `${row.learner.name} can take one more attempt.` });
    },
    onError: (error) => {
      setGranting(null);
      setNotice({ tone: 'danger', text: error.message });
    },
  });

  function actionsFor(row: Row): MenuAction[] {
    const actions: MenuAction[] = [];
    if (row.status !== 'IN_PROGRESS') {
      actions.push({
        id: 'review',
        label: row.status === 'PENDING_REVIEW' ? 'Grade' : 'Review answers',
        onAction: () => {
          void navigate(`/admin/grading/${row.id}`);
        },
      });
    }
    if (row.result !== null && row.result.releasedAt === null) {
      actions.push({
        id: 'release',
        label: 'Release result',
        onAction: () => {
          setNotice(null);
          release.mutate(row);
        },
      });
    }
    if (row.canGrantAttempt) {
      actions.push({
        id: 'grant',
        label: 'Allow another attempt',
        onAction: () => {
          setNotice(null);
          setGranting(row);
        },
      });
    }
    return actions;
  }

  return (
    <section aria-labelledby="attempts-heading" className={styles.section}>
      <h2 id="attempts-heading" className={editor.sectionTitle}>
        Attempts
      </h2>
      {notice !== null && <Banner tone={notice.tone}>{notice.text}</Banner>}
      {attempts.isPending && (
        <p role="status" className={styles.meta}>
          Loading attempts…
        </p>
      )}
      {attempts.isError && (
        <Banner
          tone="danger"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void attempts.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {attempts.error.message}
        </Banner>
      )}
      {attempts.data?.items.length === 0 && (
        <p className={styles.meta}>No learner has started this assessment yet.</p>
      )}
      {attempts.data !== undefined && attempts.data.items.length > 0 && (
        <div
          className={list.tableWrap}
          role="region"
          aria-labelledby="attempts-caption"
          tabIndex={0}
        >
          <table className={list.table}>
            <caption id="attempts-caption" className="visually-hidden">
              Learner attempts at this assessment
            </caption>
            <thead>
              <tr>
                <th scope="col">Learner</th>
                <th scope="col">Attempt</th>
                <th scope="col">Status</th>
                <th scope="col">Score</th>
                <th scope="col">Submitted</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {attempts.data.items.map((row) => {
                const status = ATTEMPT_STATUS[row.status];
                const actions = actionsFor(row);
                return (
                  <tr key={row.id}>
                    <td>
                      <span className={list.name}>{row.learner.name}</span>
                      <span className={list.email}>{row.learner.email}</span>
                    </td>
                    <td>
                      {row.attemptNo}
                      <span className={list.email}>Version {row.versionNo}</span>
                    </td>
                    <td>
                      <StatusLabel tone={status.tone}>{status.label}</StatusLabel>
                    </td>
                    <td>
                      {row.result === null ? (
                        '—'
                      ) : (
                        <>
                          {resultText(row.result)}
                          <span className={list.email}>
                            {row.result.passed ? 'Passed' : 'Not passed'} ·{' '}
                            {row.result.releasedAt === null ? 'Held' : 'Released'}
                          </span>
                        </>
                      )}
                    </td>
                    <td className={list.date}>
                      {row.submittedAt === null ? '—' : dateTime.format(new Date(row.submittedAt))}
                    </td>
                    <td className={list.actionsCell}>
                      {actions.length > 0 && (
                        <ActionMenu
                          label={`Actions for ${row.learner.name}, attempt ${String(row.attemptNo)}`}
                          actions={actions}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog
        title={
          granting === null
            ? 'Allow another attempt'
            : `Allow ${granting.learner.name} another attempt?`
        }
        isOpen={granting !== null}
        onOpenChange={(open) => {
          if (!open) setGranting(null);
        }}
      >
        <p className={list.dialogText}>
          They can start one more attempt on the current published version. Earlier attempts and
          results are kept; the latest graded attempt becomes their score.
        </p>
        <DialogActions>
          <Button variant="secondary" slot="close" isDisabled={grant.isPending}>
            Cancel
          </Button>
          <Button
            isPending={grant.isPending}
            onPress={() => {
              if (granting !== null) grant.mutate(granting);
            }}
          >
            Allow another attempt
          </Button>
        </DialogActions>
      </Dialog>
    </section>
  );
}
