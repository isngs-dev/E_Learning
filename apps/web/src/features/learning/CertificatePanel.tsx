import type { Certificate } from '@elearning/contracts';
import { DownloadSimpleIcon } from '@phosphor-icons/react';
import { StatusLabel } from '../../design-system/components/StatusLabel.tsx';
import { myCertificatePdfUrl } from './api.ts';
import styles from './Learning.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** The learner's certificate, or what earns one (D-07). Nothing when the course awards none. */
export function CertificatePanel({
  certificate,
  awardsCertificate,
}: {
  certificate: Certificate | null;
  awardsCertificate: boolean;
}) {
  if (certificate === null) {
    if (!awardsCertificate) return null;
    return (
      <section className={styles.panel} aria-labelledby="certificate-heading">
        <h2 id="certificate-heading" className={styles.progressLabel}>
          Certificate
        </h2>
        <p className={styles.muted}>
          You receive a certificate when you have marked every required material as completed and
          passed the final course assessment.
        </p>
      </section>
    );
  }
  return (
    <section className={styles.panel} aria-labelledby="certificate-heading">
      <h2 id="certificate-heading" className={styles.progressLabel}>
        Certificate{' '}
        <StatusLabel tone={certificate.status === 'ISSUED' ? 'success' : 'neutral'}>
          {certificate.status === 'ISSUED' ? 'Issued' : 'Revoked'}
        </StatusLabel>
      </h2>
      <p className={styles.meta}>
        Issued {dateFormat.format(new Date(certificate.issuedAt))} · Reference{' '}
        {certificate.reference}
      </p>
      {certificate.status === 'ISSUED' ? (
        <a className={styles.action} href={myCertificatePdfUrl(certificate.id)} download>
          <DownloadSimpleIcon aria-hidden="true" size={16} weight="bold" />
          Download certificate (PDF)
        </a>
      ) : (
        <p className={styles.muted}>
          This certificate was revoked
          {certificate.revokedAt === null
            ? ''
            : ` on ${dateFormat.format(new Date(certificate.revokedAt))}`}
          : {certificate.revokedReason}
        </p>
      )}
    </section>
  );
}
