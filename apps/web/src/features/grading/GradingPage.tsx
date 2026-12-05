import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import styles from '../../design-system/components/ListPage.module.css';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { gradingQueueQuery } from './api.ts';
import { dateTime } from './labels.ts';

export function GradingPage() {
  const queue = useQuery(gradingQueueQuery());

  return (
    <div className={styles.page}>
      <PageHeader
        title="Grading"
        description="Submitted attempts with descriptive answers to grade, oldest first."
      />
      {queue.isPending && (
        <p role="status" className={styles.loading}>
          Loading attempts…
        </p>
      )}
      {queue.isError && (
        <Banner
          tone="danger"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void queue.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {queue.error.message}
        </Banner>
      )}
      {queue.data?.items.length === 0 && (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>Nothing to grade</p>
          <p>When a learner submits a descriptive answer, the attempt appears here.</p>
        </div>
      )}
      {queue.data !== undefined && queue.data.items.length > 0 && (
        <div
          className={styles.tableWrap}
          role="region"
          aria-labelledby="grading-caption"
          tabIndex={0}
        >
          <table className={styles.table}>
            <caption id="grading-caption" className="visually-hidden">
              Attempts waiting for grading
            </caption>
            <thead>
              <tr>
                <th scope="col">Learner</th>
                <th scope="col">Assessment</th>
                <th scope="col">Submitted</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {queue.data.items.map((item) => (
                <tr key={item.attemptId}>
                  <td>
                    <span className={styles.name}>{item.learner.name}</span>
                    <span className={styles.email}>{item.learner.email}</span>
                  </td>
                  <td>
                    <span className={styles.name}>{item.assessmentTitle}</span>
                    <span className={styles.email}>
                      {item.courseTitle} · Version {item.versionNo}
                    </span>
                  </td>
                  <td className={styles.date}>{dateTime.format(new Date(item.submittedAt))}</td>
                  <td className={styles.actionsCell}>
                    <Link to={`/admin/grading/${item.attemptId}`}>
                      Grade
                      <span className="visually-hidden">
                        {' '}
                        {item.learner.name}’s {item.assessmentTitle}
                      </span>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
