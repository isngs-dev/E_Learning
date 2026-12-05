import { z } from 'zod';

const timestamp = z.iso.datetime({ offset: true });

export const CertificateStatusSchema = z.enum(['ISSUED', 'REVOKED']);

/** A certificate as its learner and Admins see it (D-07). */
export const CertificateSchema = z.object({
  id: z.uuid(),
  /** e.g. EL-7K3P-9QXM-2D4R */
  reference: z.string(),
  learnerName: z.string(),
  courseTitle: z.string(),
  issuedAt: timestamp,
  status: CertificateStatusSchema,
  revokedAt: timestamp.nullable(),
  revokedReason: z.string().nullable(),
});

export const RevokeCertificateSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason of at least 3 characters').max(500),
});

/** Exactly what an anonymous verifier is shown (D-25). */
export const CertificateVerificationSchema = z.object({
  reference: z.string(),
  learnerName: z.string(),
  courseTitle: z.string(),
  issuedAt: timestamp,
  status: CertificateStatusSchema,
});

export const ReferenceParamsSchema = z.object({ reference: z.string().max(64) });

export type CertificateStatus = z.infer<typeof CertificateStatusSchema>;
export type Certificate = z.infer<typeof CertificateSchema>;
export type RevokeCertificate = z.infer<typeof RevokeCertificateSchema>;
export type CertificateVerification = z.infer<typeof CertificateVerificationSchema>;
