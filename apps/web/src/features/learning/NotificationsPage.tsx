import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { markNotificationsRead, notificationsQuery } from './api.ts';
import styles from './Learning.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** D-48: notices of batch changes. Opening the page marks them read. */
export function NotificationsPage() {
  const queryClient = useQueryClient();
  const notifications = useQuery(notificationsQuery());
  const markRead = useMutation({
    mutationFn: markNotificationsRead,
    // Clears the menu count but keeps the "New" labels until the next refresh.
    onSuccess: () => {
      queryClient.setQueryData(notificationsQuery().queryKey, (old) =>
        old === undefined ? old : { ...old, unread: 0 },
      );
    },
  });
  const unread = notifications.data?.unread ?? 0;
  const { mutate } = markRead;
  useEffect(() => {
    if (unread > 0) mutate();
  }, [unread, mutate]);

  return (
    <div className={styles.page}>
      <PageHeader
        title="Notifications"
        description="When an administrator adds you to a batch, it is listed here and emailed to you."
      />

      {notifications.isPending && (
        <p role="status" className={styles.muted}>
          Loading notifications…
        </p>
      )}

      {notifications.isError && (
        <Banner
          tone="danger"
          title="Notifications could not be loaded"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void notifications.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {notifications.error.message}
        </Banner>
      )}

      {notifications.data?.items.length === 0 && (
        <div className={styles.empty}>
          <p className={styles.emptyTitle}>No notifications</p>
          <p className={styles.muted}>You have no notifications yet.</p>
        </div>
      )}

      {notifications.data !== undefined && notifications.data.items.length > 0 && (
        <ul className={styles.courseList}>
          {notifications.data.items.map((n) => (
            <li key={n.id} className={styles.courseCard}>
              <p>
                You were added to the batch <strong>{n.batchName}</strong> for{' '}
                <Link to={`/learner/courses/${n.courseId}`}>{n.courseTitle}</Link>.
              </p>
              <div className={styles.cardStatus}>
                <span className={styles.code}>
                  <time dateTime={n.createdAt}>{dateFormat.format(new Date(n.createdAt))}</time>
                </span>
                {!n.read && <StatusLabel tone="info">New</StatusLabel>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
