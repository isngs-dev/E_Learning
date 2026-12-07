import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { ApiError, formValues, postJson } from '../../lib/api-client.ts';
import { useCurrentUser } from '../auth/current-user.ts';
import { NewPasswordFields } from '../auth/NewPasswordFields.tsx';
import { ROLE_LABELS } from '../users/labels.ts';
import styles from './AccountPage.module.css';
import { TwoFactorSetup } from './TwoFactorSetup.tsx';
import { cx } from '../../design-system/cx.ts';

export function AccountPage() {
  const user = useCurrentUser();
  // Remounting the form after success clears every field, including the controlled one.
  const [formKey, setFormKey] = useState(0);
  const change = useMutation({
    mutationFn: ({ currentPassword = '', newPassword = '' }: Record<string, string>) =>
      postJson('/api/v1/me/password', { currentPassword, newPassword }),
    onSuccess: () => {
      setFormKey((key) => key + 1);
    },
  });

  const [settingUp, setSettingUp] = useState(false);

  if (settingUp && !user.twoFactorEnabled) {
    return (
      <TwoFactorSetup
        onSkip={() => {
          setSettingUp(false);
        }}
      />
    );
  }

  return (
    <div className={cx(styles.page)}>
      <PageHeader title="Account" description="Your profile and sign-in details." />

      <section aria-labelledby="profile-heading" className={cx(styles.section)}>
        <h2 id="profile-heading" className={cx(styles.sectionTitle)}>
          Profile
        </h2>
        <dl className={cx(styles.details)}>
          <div>
            <dt>Name</dt>
            <dd>{user.name}</dd>
          </div>
          <div>
            <dt>Email address</dt>
            <dd>{user.email}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{ROLE_LABELS[user.role]}</dd>
          </div>
        </dl>
        <p className={cx(styles.note)}>
          To change your name or email address, contact an administrator.
        </p>
      </section>

      <section aria-labelledby="password-heading" className={cx(styles.section)}>
        <h2 id="password-heading" className={cx(styles.sectionTitle)}>
          Change password
        </h2>
        {change.isSuccess && (
          <Banner tone="success">
            Your password has been changed. Any other devices signed in to your account have been
            signed out.
          </Banner>
        )}
        {change.isError && !(change.error instanceof ApiError && change.error.status === 400) && (
          <Banner tone="danger">{change.error.message}</Banner>
        )}
        <Form
          key={formKey}
          className={cx(styles.form)}
          validationErrors={change.error instanceof ApiError ? change.error.fieldErrors : {}}
          onSubmit={(event) => {
            event.preventDefault();
            change.mutate(formValues(event.currentTarget));
          }}
        >
          <TextField
            label="Current password"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            isRequired
            revealable
          />
          <NewPasswordFields name="newPassword" />
          <div>
            <Button type="submit" isPending={change.isPending}>
              {change.isPending ? 'Saving…' : 'Change password'}
            </Button>
          </div>
        </Form>
      </section>

      {user.role === 'ADMIN' && (
        <section aria-labelledby="two-step-heading" className={cx(styles.section)}>
          <h2 id="two-step-heading" className={cx(styles.sectionTitle)}>
            Two-step sign-in
          </h2>
          {user.twoFactorEnabled ? (
            <p>On. Sign-in asks for a code from your authenticator app.</p>
          ) : (
            <>
              <p>Off. Add a code from an authenticator app to protect your Admin account.</p>
              <div>
                <Button
                  onPress={() => {
                    setSettingUp(true);
                  }}
                >
                  Set up two-step sign-in
                </Button>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
