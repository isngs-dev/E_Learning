import { DownloadSimpleIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Form } from 'react-aria-components';
import { Banner } from '../../design-system/components/Banner.tsx';
import { Button } from '../../design-system/components/Button.tsx';
import { Dialog, DialogActions } from '../../design-system/components/Dialog.tsx';
import list from '../../design-system/components/ListPage.module.css';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { TextField } from '../../design-system/components/TextField.tsx';
import { cx } from '../../design-system/cx.ts';
import { ApiError, formValues } from '../../lib/api-client.ts';
import { dateFormat } from '../assessments/labels.ts';
import editor from '../courses/CourseEditor.module.css';
import { adminCertificatePdfUrl, enrolmentCertificateQuery, revokeCertificate } from './api.ts';
import styles from './Performance.module.css';

/** S8.4: the learner's certificate for this course, with download and revocation. */
export function CertificateSection({ enrolmentId }: { enrolmentId: string }) {
  const queryClient = useQueryClient();
  const query = enrolmentCertificateQuery(enrolmentId);
  const result = useQuery(query);
  const [revoking, setRevoking] = useState(false);
  const revoke = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => revokeCertificate(id, reason),
    onSuccess: () => {
      setRevoking(false);
      void queryClient.invalidateQueries({ queryKey: query.queryKey });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
    },
  });

  let body;
  if (result.isPending) {
    body = <p role="status">Loading certificate…</p>;
  } else if (result.isError) {
    body = (
      <Banner
        tone="danger"
        actions={
          <Button
            variant="secondary"
            onPress={() => {
              void result.refetch();
            }}
          >
            Try again
          </Button>
        }
      >
        {result.error.message}
      </Banner>
    );
  } else if (result.data.certificate === null) {
    body = (
      <p className={styles.note}>
        Not issued yet. It is issued automatically when the learner has completed every required
        material and passed the course post-assessment.
      </p>
    );
  } else {
    const c = result.data.certificate;
    body = (
      <div className={styles.aiCard}>
        <h3 className={styles.insightHeading}>
          {c.reference}{' '}
          <StatusLabel tone={c.status === 'ISSUED' ? 'success' : 'neutral'}>
            {c.status === 'ISSUED' ? 'Valid' : 'Revoked'}
          </StatusLabel>
        </h3>
        <p className={styles.note}>
          Issued to {c.learnerName} for {c.courseTitle} on {dateFormat.format(new Date(c.issuedAt))}
          .
        </p>
        {c.status === 'REVOKED' && (
          <p className={styles.note}>
            Revoked{c.revokedAt === null ? '' : ` on ${dateFormat.format(new Date(c.revokedAt))}`}:{' '}
            {c.revokedReason}
          </p>
        )}
        <div className={styles.aiActions}>
          <a className={styles.download} href={adminCertificatePdfUrl(c.id)} download>
            <DownloadSimpleIcon aria-hidden="true" size={16} weight="bold" />
            Download PDF
          </a>
          {c.status === 'ISSUED' && (
            <Button
              variant="secondary"
              onPress={() => {
                revoke.reset();
                setRevoking(true);
              }}
            >
              Revoke…
            </Button>
          )}
        </div>
        <Dialog
          title="Revoke this certificate?"
          role="alertdialog"
          isOpen={revoking}
          onOpenChange={setRevoking}
        >
          <p className={list.dialogText}>
            The learner can no longer download it, and anyone checking reference {c.reference} sees
            it as revoked. This cannot be undone, and no new certificate is issued for this course.
          </p>
          {revoke.isError && Object.keys(fieldErrorsOf(revoke.error)).length === 0 && (
            <Banner tone="danger">{revoke.error.message}</Banner>
          )}
          <Form
            className={cx(list.dialogForm)}
            validationErrors={fieldErrorsOf(revoke.error)}
            onSubmit={(event) => {
              event.preventDefault();
              revoke.mutate({ id: c.id, reason: formValues(event.currentTarget).reason ?? '' });
            }}
          >
            <TextField
              label="Reason"
              name="reason"
              description="Kept on record with your name. Not shown on the public check."
              multiline
              minLength={3}
              maxLength={500}
              isRequired
              autoFocus
            />
            <DialogActions>
              <Button variant="secondary" slot="close">
                Cancel
              </Button>
              <Button type="submit" variant="danger" isPending={revoke.isPending}>
                {revoke.isPending ? 'Revoking…' : 'Revoke certificate'}
              </Button>
            </DialogActions>
          </Form>
        </Dialog>
      </div>
    );
  }

  return (
    <section aria-labelledby="certificate-heading" className={styles.section}>
      <h2 id="certificate-heading" className={editor.sectionTitle}>
        Certificate
      </h2>
      {body}
    </section>
  );
}

const fieldErrorsOf = (error: Error | null) => (error instanceof ApiError ? error.fieldErrors : {});
