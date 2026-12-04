import { InspectPasswordTokenResponseSchema } from '@elearning/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Form } from 'react-aria-components';
import { Link, useLocation, useNavigate } from 'react-router';
import { FullPageStatus } from '../../app/FullPageStatus.tsx';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { ApiError, formValues, postJson } from '../../lib/api-client.ts';
import styles from './AuthPage.module.css';
import { NewPasswordFields } from './NewPasswordFields.tsx';
import { SESSION_KEY } from './session.ts';
import { cx } from '../../design-system/cx.ts';

/**
 * Invitation and reset links carry the token in the URL fragment, which browsers never
 * send to the server. It is removed from the address bar as soon as the page loads.
 */
export function SetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token') ?? '');

  useEffect(() => {
    if (location.hash !== '') void navigate(location.pathname, { replace: true });
  }, [location.hash, location.pathname, navigate]);

  const inspection = useQuery({
    queryKey: ['password-token', token],
    queryFn: () =>
      postJson('/api/v1/auth/password/inspect', { token }, InspectPasswordTokenResponseSchema),
    enabled: token.length >= 20,
    staleTime: Infinity,
    retry: false,
  });

  const setPassword = useMutation({
    mutationFn: (password: string) => postJson('/api/v1/auth/password/set', { token, password }),
    onSuccess: () => {
      // Setting a password ends every session, including any in this browser.
      queryClient.setQueryData(SESSION_KEY, null);
    },
  });

  const linkInvalid =
    token.length < 20 ||
    inspection.data?.status === 'invalid' ||
    (setPassword.error instanceof ApiError && setPassword.error.code === 'invalid-link');

  if (linkInvalid) return <InvalidLink />;
  if (inspection.isPending) return <FullPageStatus>Checking your link…</FullPageStatus>;
  if (inspection.isError) {
    return (
      <div className={cx(styles.page)}>
        <PageHeader title="Set your password" />
        <Banner tone="danger">{inspection.error.message}</Banner>
      </div>
    );
  }

  const invitation = inspection.data.status === 'valid' && inspection.data.purpose === 'INVITATION';
  if (setPassword.isSuccess) {
    return (
      <div className={cx(styles.page)}>
        <PageHeader
          title={invitation ? 'Your password is set' : 'Your password has been changed'}
        />
        <Banner tone="success" actions={<Link to="/sign-in">Sign in</Link>}>
          You can now sign in with your new password.
          {!invitation && ' Any other devices signed in to your account have been signed out.'}
        </Banner>
      </div>
    );
  }

  return (
    <div className={cx(styles.page)}>
      <PageHeader
        title={invitation ? 'Set your password' : 'Choose a new password'}
        description={
          invitation
            ? 'Welcome. Choose a password to finish setting up your account.'
            : 'Choose a new password for your account.'
        }
      />
      {setPassword.isError && serverFieldErrors(setPassword.error).newPassword === undefined && (
        <Banner tone="danger">{setPassword.error.message}</Banner>
      )}
      <div className={cx(styles.panel)}>
        <Form
          className={cx(styles.form)}
          validationErrors={serverFieldErrors(setPassword.error)}
          onSubmit={(event) => {
            event.preventDefault();
            setPassword.mutate(formValues(event.currentTarget).newPassword ?? '');
          }}
        >
          <NewPasswordFields name="newPassword" label={invitation ? 'Password' : 'New password'} />
          <div className={cx(styles.formActions)}>
            <Button type="submit" isPending={setPassword.isPending}>
              {setPassword.isPending ? 'Saving…' : 'Save password'}
            </Button>
          </div>
        </Form>
      </div>
    </div>
  );
}

/** The API reports the policy failure on `password`; the form field is `newPassword`. */
function serverFieldErrors(error: Error | null): Record<string, string> {
  const message = error instanceof ApiError ? error.fieldErrors.password : undefined;
  return message === undefined ? {} : { newPassword: message };
}

function InvalidLink() {
  return (
    <div className={cx(styles.page)}>
      <PageHeader title="This link cannot be used" />
      <Banner
        tone="warning"
        actions={
          <>
            <Link to="/forgot-password">Request a new link</Link>
            <Link to="/sign-in">Go to sign in</Link>
          </>
        }
      >
        The link is invalid, has expired or has already been used. Links can be used once. Password
        reset links expire after 1 hour and invitation links after 72 hours.
      </Banner>
    </div>
  );
}
