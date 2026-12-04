import type { ComponentStatus } from '@elearning/contracts';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { readinessQuery } from './api.ts';
import styles from './SystemStatusPage.module.css';

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });

function ComponentState({ status }: { status: ComponentStatus | 'unknown' | 'checking' }) {
  switch (status) {
    case 'ok':
      return <StatusLabel tone="success">Available</StatusLabel>;
    case 'unavailable':
      return <StatusLabel tone="danger">Unavailable</StatusLabel>;
    case 'checking':
      return <StatusLabel tone="neutral">Checking</StatusLabel>;
    case 'unknown':
      return <StatusLabel tone="warning">Unknown</StatusLabel>;
  }
}

export function SystemStatusPage() {
  const query = useQuery(readinessQuery);
  const { isFetching, refetch, dataUpdatedAt, errorUpdatedAt } = query;
  const checkedAt = Math.max(dataUpdatedAt, errorUpdatedAt);

  let server: ComponentStatus | 'checking';
  let database: ComponentStatus | 'checking' | 'unknown';
  let summary: string;
  switch (query.status) {
    case 'pending':
      server = 'checking';
      database = 'checking';
      summary = 'Checking service status…';
      break;
    case 'error':
      server = 'unavailable';
      database = 'unknown';
      summary = 'The application server could not be reached.';
      break;
    case 'success':
      server = 'ok';
      database = query.data.checks.database;
      summary =
        query.data.status === 'ok'
          ? 'All services are available.'
          : 'Some services are unavailable.';
      break;
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="System status"
        description="Current readiness of the platform services."
        actions={
          <Button
            variant="secondary"
            isPending={isFetching}
            onPress={() => {
              void refetch();
            }}
          >
            {isFetching ? 'Checking…' : 'Check again'}
          </Button>
        }
      />

      <section aria-labelledby="services-heading" className={styles.panel}>
        <h2 id="services-heading" className={styles.panelTitle}>
          Services
        </h2>
        <p role="status" className={styles.summary}>
          {summary}
        </p>
        <dl className={styles.list}>
          <div className={styles.row}>
            <dt>Application server</dt>
            <dd>
              <ComponentState status={server} />
            </dd>
          </div>
          <div className={styles.row}>
            <dt>Database</dt>
            <dd>
              <ComponentState status={database} />
            </dd>
          </div>
        </dl>
        {checkedAt > 0 && (
          <p className={styles.meta}>Last checked at {timeFormat.format(checkedAt)}</p>
        )}
      </section>
    </div>
  );
}
