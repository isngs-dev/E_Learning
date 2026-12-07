import {
  SessionResponseSchema,
  TwoFactorSetupResponseSchema,
  type TwoFactorSetupResponse,
} from '@elearning/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues, postJson } from '../../lib/api-client.ts';
import { SESSION_KEY } from '../auth/session.ts';
import styles from './AccountPage.module.css';
import { QrCode } from './QrCode.tsx';

/** The key from the otpauth:// address, in groups of four for typing. */
function keyOf(totpUri: string): string {
  const secret = new URL(totpUri).searchParams.get('secret') ?? '';
  return secret.replace(/(.{4})/g, '$1 ').trim();
}

/**
 * D-35: sets up an authenticator app. When two-step sign-in is compulsory there is no
 * `onSkip` and the server refuses Admin routes until it is done; otherwise "Not now" skips it.
 */
export function TwoFactorSetup({ onSkip }: { onSkip?: () => void }) {
  const queryClient = useQueryClient();
  const [setup, setSetup] = useState<TwoFactorSetupResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const start = useMutation({
    mutationFn: (body: Record<string, string>) =>
      postJson('/api/v1/me/two-factor/setup', body, TwoFactorSetupResponseSchema),
    onSuccess: setSetup,
  });
  const confirm = useMutation({
    mutationFn: (body: Record<string, string>) =>
      postJson('/api/v1/me/two-factor/confirm', body, SessionResponseSchema),
    onSuccess: ({ user }) => {
      queryClient.setQueryData(SESSION_KEY, user);
    },
  });

  return (
    <div className={cx(styles.page)}>
      <PageHeader
        title="Set up two-step sign-in"
        description={
          onSkip === undefined
            ? 'Admin accounts need a code from an authenticator app as well as the password. Set it up once; after that, sign-in asks for the code.'
            : 'Protect your Admin account with a code from an authenticator app as well as the password. Set it up once; after that, sign-in asks for the code. You can do this later from Account.'
        }
      />

      {setup === null ? (
        <section aria-labelledby="confirm-password-heading" className={cx(styles.section)}>
          <h2 id="confirm-password-heading" className={cx(styles.sectionTitle)}>
            Confirm it’s you
          </h2>
          {start.isError && <Banner tone="danger">{start.error.message}</Banner>}
          <Form
            className={cx(styles.form)}
            validationErrors={start.error instanceof ApiError ? start.error.fieldErrors : {}}
            onSubmit={(event) => {
              event.preventDefault();
              start.mutate(formValues(event.currentTarget));
            }}
          >
            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete="current-password"
              isRequired
              revealable
            />
            <div className={cx(styles.actions)}>
              <Button type="submit" isPending={start.isPending}>
                {start.isPending ? 'Checking…' : 'Continue'}
              </Button>
              {onSkip !== undefined && (
                <Button variant="secondary" onPress={onSkip}>
                  Not now
                </Button>
              )}
            </div>
          </Form>
        </section>
      ) : (
        <>
          <section aria-labelledby="add-account-heading" className={cx(styles.section)}>
            <h2 id="add-account-heading" className={cx(styles.sectionTitle)}>
              1. Add your account to an authenticator app
            </h2>
            <p>
              In an authenticator app such as Microsoft Authenticator, Google Authenticator or a
              password manager, scan this QR code. If you can’t scan it, add an account by entering
              the key below instead, and choose a time-based code if asked.
            </p>
            <QrCode value={setup.totpUri} label="QR code for your authenticator app" />
            <p className={cx(styles.secret)}>
              <code aria-label="Set-up key">{keyOf(setup.totpUri)}</code>
            </p>
            <p className={cx(styles.note)}>
              On this device, you can <a href={setup.totpUri}>open the authenticator app</a>{' '}
              directly instead.
            </p>
          </section>

          <section aria-labelledby="recovery-heading" className={cx(styles.section)}>
            <h2 id="recovery-heading" className={cx(styles.sectionTitle)}>
              2. Save your recovery codes
            </h2>
            <p>
              If you lose your device, each of these codes signs you in once. Keep them somewhere
              safe, such as a password manager. They are not shown again.
            </p>
            <ul className={cx(styles.codes)} aria-label="Recovery codes">
              {setup.recoveryCodes.map((code) => (
                <li key={code}>
                  <code>{code}</code>
                </li>
              ))}
            </ul>
            <div>
              <Button
                variant="secondary"
                onPress={() => {
                  void navigator.clipboard.writeText(setup.recoveryCodes.join('\n')).then(() => {
                    setCopied(true);
                  });
                }}
              >
                Copy codes
              </Button>
              <span role="status" className={cx(styles.note, styles.copied)}>
                {copied ? 'Copied' : ''}
              </span>
            </div>
          </section>

          <section aria-labelledby="enter-code-heading" className={cx(styles.section)}>
            <h2 id="enter-code-heading" className={cx(styles.sectionTitle)}>
              3. Enter the code from the app
            </h2>
            {confirm.isError &&
              confirm.error instanceof ApiError &&
              confirm.error.status !== 400 && (
                <Banner tone="danger">{confirm.error.message}</Banner>
              )}
            <Form
              className={cx(styles.form)}
              validationErrors={
                confirm.error instanceof ApiError && confirm.error.status === 400
                  ? { code: confirm.error.message, ...confirm.error.fieldErrors }
                  : {}
              }
              onSubmit={(event) => {
                event.preventDefault();
                confirm.mutate(formValues(event.currentTarget));
              }}
            >
              <TextField
                label="6-digit code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                isRequired
              />
              <div className={cx(styles.actions)}>
                <Button type="submit" isPending={confirm.isPending}>
                  {confirm.isPending ? 'Checking…' : 'Turn on two-step sign-in'}
                </Button>
                {onSkip !== undefined && (
                  <Button variant="secondary" onPress={onSkip}>
                    Not now
                  </Button>
                )}
              </div>
            </Form>
          </section>
        </>
      )}
    </div>
  );
}
