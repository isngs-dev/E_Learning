import {
  SessionResponseSchema,
  SignInResponseSchema,
  type CurrentUser,
} from '@elearning/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { ApiError, formValues, postJson } from '../../lib/api-client.ts';
import styles from './AuthPage.module.css';
import { homeFor, safeNextPath, SESSION_KEY, sessionEndNotice, sessionQuery } from './session.ts';
import { cx } from '../../design-system/cx.ts';

export function SignInPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = safeNextPath(searchParams.get('next'));
  const session = useQuery(sessionQuery);

  // D-35: Admins with an authenticator app enter a code after the password.
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [expired, setExpired] = useState<string | null>(null);

  const finish = (user: CurrentUser) => {
    sessionEndNotice.shown = false;
    queryClient.setQueryData(SESSION_KEY, user);
    void navigate(next ?? homeFor(user.role), { replace: true });
  };
  const signIn = useMutation({
    mutationFn: (body: Record<string, string>) =>
      postJson('/api/v1/auth/sign-in', body, SignInResponseSchema),
    onSuccess: (result) => {
      setExpired(null);
      if ('user' in result) finish(result.user);
      else setStep('code');
    },
  });
  const verify = useMutation({
    mutationFn: (body: Record<string, string>) =>
      postJson('/api/v1/auth/two-factor', body, SessionResponseSchema),
    onSuccess: ({ user }) => {
      finish(user);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'sign-in-expired') {
        setExpired(error.message);
        setStep('password');
        signIn.reset();
        verify.reset();
      }
    },
  });

  if (session.data && !signIn.isPending && !signIn.isSuccess) {
    return <Navigate to={homeFor(session.data.role)} replace />;
  }

  if (step === 'code') {
    return (
      <div className={cx(styles.page)}>
        <PageHeader
          title="Enter your sign-in code"
          description="Open your authenticator app and enter the 6-digit code it shows for E-Learning. Lost your device? Enter one of your recovery codes instead."
        />
        {verify.isError && <Banner tone="danger">{verify.error.message}</Banner>}
        <div className={cx(styles.panel)}>
          <Form
            className={cx(styles.form)}
            validationErrors={verify.error instanceof ApiError ? verify.error.fieldErrors : {}}
            onSubmit={(event) => {
              event.preventDefault();
              verify.mutate(formValues(event.currentTarget));
            }}
          >
            <TextField
              label="Code"
              name="code"
              autoComplete="one-time-code"
              spellCheck="false"
              autoFocus
              isRequired
            />
            <div className={cx(styles.formActions)}>
              <Button type="submit" isPending={verify.isPending}>
                {verify.isPending ? 'Checking…' : 'Continue'}
              </Button>
              <Button
                variant="tertiary"
                onPress={() => {
                  setStep('password');
                  signIn.reset();
                  verify.reset();
                }}
              >
                Use a different account
              </Button>
            </div>
          </Form>
        </div>
      </div>
    );
  }

  return (
    <div className={cx(styles.page)}>
      <PageHeader title="Sign in" description="Sign in with your email address and password." />
      {expired !== null && !signIn.isError && <Banner tone="info">{expired}</Banner>}
      {sessionEndNotice.shown && expired === null && !signIn.isError && (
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
      <p className={cx(styles.altAction)}>
        New learner? <Link to="/sign-up">Create an account</Link>
      </p>
    </div>
  );
}
