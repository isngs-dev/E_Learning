import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Link } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues, postJson } from '../../lib/api-client.ts';
import styles from './AuthPage.module.css';
import { NewPasswordFields } from './NewPasswordFields.tsx';

/** D-47: an emailed 6-digit code and the new password, on one page. No link to follow. */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState<string | null>(null);
  const sendCode = useMutation({
    mutationFn: (address: string) =>
      postJson('/api/v1/auth/password/forgot', { email: address }).then(() => address),
    onSuccess: setEmail,
  });
  const reset = useMutation({
    mutationFn: ({ code = '', password = '' }: Record<string, string>) =>
      postJson('/api/v1/auth/password/reset', { email, code, password }),
  });

  if (reset.isSuccess) {
    return (
      <div className={cx(styles.page)}>
        <PageHeader title="Password changed" />
        <Banner tone="success" actions={<Link to="/sign-in">Sign in</Link>}>
          Your new password is set and every device signed in to your account has been signed out.
        </Banner>
      </div>
    );
  }

  if (email !== null) {
    const fieldErrors =
      reset.error instanceof ApiError && reset.error.status === 400 ? reset.error.fieldErrors : {};
    const shownInFields = Object.keys(fieldErrors).length > 0;
    return (
      <div className={cx(styles.page)}>
        <PageHeader
          title="Choose a new password"
          description="If an account exists for this address, we have emailed it a 6-digit code. It expires in 15 minutes."
        />
        <p className={cx(styles.sentTo)}>
          Sent to <strong>{email}</strong>
        </p>
        {reset.isError && !shownInFields && <Banner tone="danger">{reset.error.message}</Banner>}
        <div className={cx(styles.panel)}>
          <Form
            className={cx(styles.form)}
            validationErrors={fieldErrors}
            onSubmit={(event) => {
              event.preventDefault();
              reset.mutate(formValues(event.currentTarget));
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
            <NewPasswordFields name="password" />
            <div className={cx(styles.formActions)}>
              <Button type="submit" isPending={reset.isPending}>
                {reset.isPending ? 'Saving…' : 'Set new password'}
              </Button>
              <Button
                variant="tertiary"
                isPending={sendCode.isPending}
                onPress={() => {
                  reset.reset();
                  sendCode.mutate(email);
                }}
              >
                Send a new code
              </Button>
            </div>
          </Form>
        </div>
        <p className={cx(styles.altAction)}>
          <Link to="/sign-in">Back to sign in</Link>
        </p>
      </div>
    );
  }

  return (
    <div className={cx(styles.page)}>
      <PageHeader
        title="Reset your password"
        description="Enter your email address. We will send you a 6-digit code to set a new password on the next screen."
      />
      {sendCode.isError && <Banner tone="danger">{sendCode.error.message}</Banner>}
      <div className={cx(styles.panel)}>
        <Form
          className={cx(styles.form)}
          validationErrors={sendCode.error instanceof ApiError ? sendCode.error.fieldErrors : {}}
          onSubmit={(event) => {
            event.preventDefault();
            sendCode.mutate(formValues(event.currentTarget).email ?? '');
          }}
        >
          <TextField
            label="Email address"
            name="email"
            type="email"
            autoComplete="username"
            isRequired
          />
          <div className={cx(styles.formActions)}>
            <Button type="submit" isPending={sendCode.isPending}>
              {sendCode.isPending ? 'Sending…' : 'Send code'}
            </Button>
            <Link to="/sign-in" className={cx(styles.secondaryLink)}>
              Back to sign in
            </Link>
          </div>
        </Form>
      </div>
    </div>
  );
}
