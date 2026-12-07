import { SessionResponseSchema } from '@elearning/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Link, Navigate, useNavigate } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues, postJson } from '../../lib/api-client.ts';
import styles from './AuthPage.module.css';
import { NewPasswordFields } from './NewPasswordFields.tsx';
import { homeFor, SESSION_KEY, sessionEndNotice, sessionQuery } from './session.ts';

interface Details {
  name: string;
  email: string;
  password: string;
}

/**
 * Learner sign-up (D-16 revised, D-47): the details first, then the 6-digit code emailed to
 * the address. The account is created only once the code is accepted.
 */
export function SignUpPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const session = useQuery(sessionQuery);
  const [details, setDetails] = useState<Details | null>(null);

  const sendCode = useMutation({
    mutationFn: (input: Details) =>
      postJson('/api/v1/auth/sign-up/code', { email: input.email }).then(() => input),
    onSuccess: setDetails,
  });
  const create = useMutation({
    mutationFn: (code: string) =>
      postJson('/api/v1/auth/sign-up', { ...details, code }, SessionResponseSchema),
    onSuccess: ({ user }) => {
      sessionEndNotice.shown = false;
      queryClient.setQueryData(SESSION_KEY, user);
      void navigate(homeFor(user.role), { replace: true });
    },
  });

  if (session.data && !create.isSuccess) {
    return <Navigate to={homeFor(session.data.role)} replace />;
  }

  if (details !== null) {
    const codeError =
      create.error instanceof ApiError && create.error.code === 'invalid-code'
        ? { code: create.error.message }
        : {};
    return (
      <div className={cx(styles.page)}>
        <PageHeader
          title="Check your email"
          description="We sent a 6-digit code. Enter it to create your account. It expires in 15 minutes."
        />
        <p className={cx(styles.sentTo)}>
          Sent to <strong>{details.email}</strong>
        </p>
        {create.isError && !('code' in codeError) && (
          <Banner tone="danger">{create.error.message}</Banner>
        )}
        <div className={cx(styles.panel)}>
          <Form
            className={cx(styles.form)}
            validationErrors={codeError}
            onSubmit={(event) => {
              event.preventDefault();
              create.mutate(formValues(event.currentTarget).code ?? '');
            }}
          >
            <TextField
              label="6-digit code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              isRequired
            />
            <div className={cx(styles.formActions)}>
              <Button type="submit" isPending={create.isPending}>
                {create.isPending ? 'Creating…' : 'Create account'}
              </Button>
              <Button
                variant="tertiary"
                isPending={sendCode.isPending}
                onPress={() => {
                  create.reset();
                  sendCode.mutate(details);
                }}
              >
                Send a new code
              </Button>
            </div>
          </Form>
        </div>
        <p className={cx(styles.altAction)}>
          Wrong details?{' '}
          <Button
            variant="tertiary"
            onPress={() => {
              create.reset();
              setDetails(null);
            }}
          >
            Go back
          </Button>
        </p>
      </div>
    );
  }

  return (
    <div className={cx(styles.page)}>
      <PageHeader
        title="Create a learner account"
        description="We will email you a code to confirm the address belongs to you."
      />
      {sendCode.isError && <Banner tone="danger">{sendCode.error.message}</Banner>}
      <div className={cx(styles.panel)}>
        <Form
          className={cx(styles.form)}
          validationErrors={sendCode.error instanceof ApiError ? sendCode.error.fieldErrors : {}}
          onSubmit={(event) => {
            event.preventDefault();
            const { name = '', email = '', password = '' } = formValues(event.currentTarget);
            sendCode.mutate({ name, email, password });
          }}
        >
          <TextField label="Full name" name="name" autoComplete="name" isRequired />
          <TextField
            label="Email address"
            name="email"
            type="email"
            autoComplete="email"
            isRequired
          />
          <NewPasswordFields name="password" label="Password" />
          <div className={cx(styles.formActions)}>
            <Button type="submit" isPending={sendCode.isPending}>
              {sendCode.isPending ? 'Sending…' : 'Continue'}
            </Button>
          </div>
        </Form>
      </div>
      <p className={cx(styles.altAction)}>
        Already have an account? <Link to="/sign-in">Sign in</Link>
      </p>
    </div>
  );
}
