import { CertificateVerificationSchema } from '@elearning/contracts';
import { useQuery } from '@tanstack/react-query';
import { Form } from 'react-aria-components';
import { useNavigate, useParams } from 'react-router';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { PageHeader } from '../../design-system/components/PageHeader.tsx';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues, getJson } from '../../lib/api-client.ts';
import auth from '../auth/AuthPage.module.css';
import styles from './Verify.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeZone: 'UTC' });

/** S8.4, D-25: anyone can check a certificate reference. Shows five fields, nothing more. */
export function VerifyCertificatePage() {
  const { reference } = useParams();
  const navigate = useNavigate();
  const check = useQuery({
    queryKey: ['public', 'certificate', reference],
    queryFn: ({ signal }) =>
      getJson(`/api/v1/public/certificates/${encodeURIComponent(reference ?? '')}`, {
        schema: CertificateVerificationSchema,
        signal,
      }),
    enabled: reference !== undefined,
    retry: false,
  });

  let result = null;
  if (reference !== undefined) {
    if (check.isPending) {
      result = <p role="status">Checking…</p>;
    } else if (check.isError) {
      const missing = check.error instanceof ApiError && check.error.status === 404;
      result = (
        <Banner tone={missing ? 'warning' : 'danger'} {...(missing ? { title: 'Not found' } : {})}>
          {missing
            ? `No certificate has the reference “${reference}”. Check it and try again.`
            : check.error.message}
        </Banner>
      );
    } else {
      const c = check.data;
      const valid = c.status === 'ISSUED';
      result = (
        <section className={cx(auth.panel)} aria-labelledby="result-heading" aria-live="polite">
          <h2 id="result-heading" className={styles.heading}>
            Certificate {c.reference}{' '}
            <StatusLabel tone={valid ? 'success' : 'danger'}>
              {valid ? 'Valid' : 'Revoked'}
            </StatusLabel>
          </h2>
          <dl className={styles.fields}>
            <div>
              <dt>Awarded to</dt>
              <dd>{c.learnerName}</dd>
            </div>
            <div>
              <dt>Course</dt>
              <dd>{c.courseTitle}</dd>
            </div>
            <div>
              <dt>Issued</dt>
              <dd>{dateFormat.format(new Date(c.issuedAt))}</dd>
            </div>
          </dl>
          {!valid && (
            <p className={styles.note}>This certificate was revoked and is no longer valid.</p>
          )}
        </section>
      );
    }
  }

  return (
    <div className={cx(auth.page)}>
      <PageHeader
        title="Check a certificate"
        description="Enter the reference printed on the certificate, for example EL-7K3P-9QXM-2D4R."
      />
      <div className={cx(auth.panel)}>
        <Form
          className={cx(auth.form)}
          onSubmit={(event) => {
            event.preventDefault();
            const value = (formValues(event.currentTarget).reference ?? '').trim().toUpperCase();
            if (value !== '') void navigate(`/verify/${encodeURIComponent(value)}`);
          }}
        >
          <TextField
            key={reference}
            label="Certificate reference"
            name="reference"
            defaultValue={reference ?? ''}
            autoComplete="off"
            maxLength={64}
            isRequired
          />
          <div className={cx(auth.formActions)}>
            <Button type="submit">Check</Button>
          </div>
        </Form>
      </div>
      {result}
    </div>
  );
}
