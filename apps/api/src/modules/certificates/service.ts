import type { Certificate, CertificateVerification } from '@elearning/contracts';
import { and, eq, inArray } from 'drizzle-orm';
import type { Database, Db } from '../../db/client.ts';
import { certificates, enrolments } from '../../db/schema/index.ts';
import { AppError } from '../../lib/errors.ts';
import { type AuditContext, recordAudit } from '../audit/record.ts';
import type { Actor } from '../courses/service.ts';
import { certificateFacts } from '../performance/service.ts';
import { renderCertificate } from './pdf.ts';
import { isEligible, newReference, normaliseReference } from './rules.ts';

const NOT_FOUND = new AppError(404, 'not-found', 'This item does not exist.');
const SYSTEM: AuditContext = { actorUserId: null, requestId: null, ipAddress: null };

export interface CertificateSettings {
  issuer: string | undefined;
  publicOrigin: string;
}

type Row = typeof certificates.$inferSelect;

const toCertificate = (row: Row): Certificate => ({
  id: row.id,
  reference: row.reference,
  learnerName: row.learnerName,
  courseTitle: row.courseTitle,
  issuedAt: row.issuedAt.toISOString(),
  status: row.status,
  revokedAt: row.revokedAt?.toISOString() ?? null,
  revokedReason: row.revokedReason,
});

/**
 * Issues the enrolment's certificate when D-07 is met; otherwise does nothing. Called, in the
 * caller's transaction, after anything that can complete the criteria. Never issues twice.
 */
export async function issueIfEligible(db: Db, enrolmentId: string): Promise<void> {
  const [existing] = await db
    .select({ id: certificates.id })
    .from(certificates)
    .where(eq(certificates.enrolmentId, enrolmentId));
  if (existing !== undefined) return;
  const facts = await certificateFacts(db, enrolmentId);
  if (!isEligible(facts)) return;
  const [issued] = await db
    .insert(certificates)
    .values({
      reference: newReference(),
      enrolmentId,
      learnerName: facts.learnerName,
      courseTitle: facts.courseTitle,
    })
    .onConflictDoNothing({ target: certificates.enrolmentId })
    .returning({ id: certificates.id });
  if (issued !== undefined) {
    await recordAudit(db, SYSTEM, {
      action: 'certificate.issued',
      entityType: 'certificate',
      entityId: issued.id,
      metadata: { enrolmentId },
    });
  }
}

/** Certificates of some enrolments, by enrolment id. */
export async function certificatesOf(db: Db, enrolmentIds: string[]) {
  const rows =
    enrolmentIds.length === 0
      ? []
      : await db.select().from(certificates).where(inArray(certificates.enrolmentId, enrolmentIds));
  return new Map(rows.map((r) => [r.enrolmentId, toCertificate(r)]));
}

export async function enrolmentCertificate(db: Db, enrolmentId: string) {
  const [enrolment] = await db
    .select({ id: enrolments.id })
    .from(enrolments)
    .where(eq(enrolments.id, enrolmentId));
  if (enrolment === undefined) throw NOT_FOUND;
  return { certificate: (await certificatesOf(db, [enrolmentId])).get(enrolmentId) ?? null };
}

/** Final and audited; the row and its reference stay, and verification shows it as revoked. */
export async function revokeCertificate(
  database: Database,
  actor: Actor,
  id: string,
  reason: string,
): Promise<Certificate> {
  return database.transaction(async ({ db }) => {
    const [row] = await db.select().from(certificates).where(eq(certificates.id, id)).for('update');
    if (row === undefined) throw NOT_FOUND;
    if (row.status === 'REVOKED') {
      throw new AppError(409, 'certificate-revoked', 'This certificate is already revoked.');
    }
    const [updated] = await db
      .update(certificates)
      .set({
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedBy: actor.actorUserId,
        revokedReason: reason,
      })
      .where(eq(certificates.id, id))
      .returning();
    if (updated === undefined) throw NOT_FOUND;
    await recordAudit(db, actor, {
      action: 'certificate.revoked',
      entityType: 'certificate',
      entityId: id,
      metadata: { enrolmentId: row.enrolmentId },
    });
    return toCertificate(updated);
  });
}

async function pdfOf(row: Row, settings: CertificateSettings) {
  return {
    filename: `certificate-${row.reference}.pdf`,
    pdf: await renderCertificate({
      reference: row.reference,
      learnerName: row.learnerName,
      courseTitle: row.courseTitle,
      issuedAt: row.issuedAt,
      issuer: settings.issuer,
      verifyUrl: `${settings.publicOrigin}/verify/${row.reference}`,
    }),
  };
}

/** The learner's own valid certificate; anyone else's answers 404 (R-CRT-02). */
export async function learnerCertificatePdf(
  db: Db,
  settings: CertificateSettings,
  learnerId: string,
  id: string,
) {
  const [row] = await db
    .select({ certificate: certificates })
    .from(certificates)
    .innerJoin(enrolments, eq(enrolments.id, certificates.enrolmentId))
    .where(and(eq(certificates.id, id), eq(enrolments.learnerId, learnerId)));
  if (row === undefined) throw NOT_FOUND;
  if (row.certificate.status === 'REVOKED') {
    throw new AppError(409, 'certificate-revoked', 'This certificate was revoked.');
  }
  return pdfOf(row.certificate, settings);
}

/** Admins may download any certificate, revoked ones included, for the record. */
export async function adminCertificatePdf(db: Db, settings: CertificateSettings, id: string) {
  const [row] = await db.select().from(certificates).where(eq(certificates.id, id));
  if (row === undefined) throw NOT_FOUND;
  return pdfOf(row, settings);
}

/** Public check of a reference (D-25): these five fields and nothing else. */
export async function verifyCertificate(
  db: Db,
  reference: string,
): Promise<CertificateVerification> {
  const value = normaliseReference(reference);
  if (value === null) throw NOT_FOUND;
  const [row] = await db.select().from(certificates).where(eq(certificates.reference, value));
  if (row === undefined) throw NOT_FOUND;
  return {
    reference: row.reference,
    learnerName: row.learnerName,
    courseTitle: row.courseTitle,
    issuedAt: row.issuedAt.toISOString(),
    status: row.status,
  };
}
