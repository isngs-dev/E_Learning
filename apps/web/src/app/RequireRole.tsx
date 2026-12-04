import type { CurrentUser, Role } from '@elearning/contracts';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Button } from '../design-system/components/Button.tsx';
import { Banner } from '../design-system/components/Banner.tsx';
import { homeFor, sessionQuery } from '../features/auth/session.ts';
import { FullPageStatus } from './FullPageStatus.tsx';
import styles from './FullPageStatus.module.css';

/**
 * Convenience guard only: it keeps people on screens for their role. Every API call is
 * authorised again on the server.
 */
export function RequireRole({
  role,
  children,
}: {
  role: Role;
  children: (user: CurrentUser) => ReactNode;
}) {
  const session = useQuery(sessionQuery);
  const location = useLocation();

  if (session.isPending) return <FullPageStatus>Checking your session…</FullPageStatus>;
  if (session.isError) {
    return (
      <main id="main" className={styles.errorPage}>
        <Banner
          tone="danger"
          title="Your session could not be checked"
          actions={
            <Button
              variant="secondary"
              onPress={() => {
                void session.refetch();
              }}
            >
              Try again
            </Button>
          }
        >
          {session.error.message}
        </Banner>
      </main>
    );
  }
  if (session.data === null) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/sign-in?next=${next}`} replace />;
  }
  if (session.data.role !== role) return <Navigate to={homeFor(session.data.role)} replace />;
  return children(session.data);
}

/** `/`: sends people to sign-in or to their role's home. */
export function RootRedirect() {
  const session = useQuery(sessionQuery);
  if (session.isPending) return <FullPageStatus>Checking your session…</FullPageStatus>;
  if (session.data === null || session.data === undefined)
    return <Navigate to="/sign-in" replace />;
  return <Navigate to={homeFor(session.data.role)} replace />;
}
