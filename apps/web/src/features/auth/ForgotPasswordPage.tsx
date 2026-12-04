import { useMutation } from '@tanstack/react-query';
import { Form } from 'react-aria-components';
import { Link } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { formValues, postJson } from '../../lib/api-client.ts';
import styles from './AuthPage.module.css';
import { cx } from '../../design-system/cx.ts';

export function ForgotPasswordPage() {
  const request = useMutation({
    mutationFn: (body: Record<string, string>) => postJson('/api/v1/auth/password/forgot', body),
  });

  return (
    <div className={cx(styles.page)}>
      <PageHeader
        title="Reset your password"
        description="Enter your email address and we will send you a link to choose a new password."
      />
      {request.isSuccess ? (
        <Banner
          tone="success"
          title="Check your email"
          actions={<Link to="/sign-in">Back to sign in</Link>}
        >
          If an account exists for this address, we have sent it a link to set a new password. The
          link can be used once and expires after 1 hour.
        </Banner>
      ) : (
        <>
          {request.isError && <Banner tone="danger">{request.error.message}</Banner>}
          <div className={cx(styles.panel)}>
            <Form
              className={cx(styles.form)}
              onSubmit={(event) => {
                event.preventDefault();
                request.mutate(formValues(event.currentTarget));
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
                <Button type="submit" isPending={request.isPending}>
                  {request.isPending ? 'Sending…' : 'Send reset link'}
                </Button>
                <Link to="/sign-in" className={cx(styles.secondaryLink)}>
                  Back to sign in
                </Link>
              </div>
            </Form>
          </div>
        </>
      )}
    </div>
  );
}
