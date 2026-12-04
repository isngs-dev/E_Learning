import { SessionResponseSchema } from '@elearning/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Form } from 'react-aria-components';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { formValues, postJson } from '../../lib/api-client.ts';
import styles from './AuthPage.module.css';
import { homeFor, safeNextPath, SESSION_KEY, sessionEndNotice, sessionQuery } from './session.ts';
import { cx } from '../../design-system/cx.ts';

export function SignInPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = safeNextPath(searchParams.get('next'));
  const session = useQuery(sessionQuery);

  const signIn = useMutation({
    mutationFn: (body: Record<string, string>) =>
      postJson('/api/v1/auth/sign-in', body, SessionResponseSchema),
    onSuccess: ({ user }) => {
      sessionEndNotice.shown = false;
      queryClient.setQueryData(SESSION_KEY, user);
      void navigate(next ?? homeFor(user.role), { replace: true });
    },
  });

  if (session.data && !signIn.isPending && !signIn.isSuccess) {
    return <Navigate to={homeFor(session.data.role)} replace />;
  }

  return (
    <div className={cx(styles.page)}>
      <PageHeader
        title="Sign in"
        description="Use the email address your administrator registered for you."
      />
      {sessionEndNotice.shown && !signIn.isError && (
        <Banner tone="info">Your session has ended. Sign in again to continue.</Banner>
      )}
      {signIn.isError && <Banner tone="danger">{signIn.error.message}</Banner>}
      <div className={cx(styles.panel)}>
        <Form
          className={cx(styles.form)}
          onSubmit={(event) => {
            event.preventDefault();
            signIn.mutate(formValues(event.currentTarget));
          }}
        >
          <TextField
            label="Email address"
            name="email"
            type="email"
            autoComplete="username"
            isRequired
          />
          <TextField
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            isRequired
            revealable
          />
          <div className={cx(styles.formActions)}>
            <Button type="submit" isPending={signIn.isPending}>
              {signIn.isPending ? 'Signing in…' : 'Sign in'}
            </Button>
            <Link to="/forgot-password" className={cx(styles.secondaryLink)}>
              Forgot your password?
            </Link>
          </div>
        </Form>
      </div>
    </div>
  );
}
