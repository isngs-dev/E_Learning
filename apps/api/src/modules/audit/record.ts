import type { Db } from '../../db/client.ts';
import { auditEvents } from '../../db/schema/index.ts';

export interface AuditContext {
  actorUserId: string | null;
  requestId: string | null;
  ipAddress: string | null;
}

export interface AuditEvent {
  action: string;
  entityType?: string;
  entityId?: string;
  /** Identifiers and outcomes only — never passwords, tokens or free-text submissions. */
  metadata?: Record<string, string | number | boolean | null>;
}

/** Writes an audit row; call inside the same transaction as the change it records. */
export async function recordAudit(db: Db, context: AuditContext, event: AuditEvent): Promise<void> {
  await db.insert(auditEvents).values({
    actorUserId: context.actorUserId,
    requestId: context.requestId,
    ipAddress: context.ipAddress,
    action: event.action,
    entityType: event.entityType ?? null,
    entityId: event.entityId ?? null,
    metadata: event.metadata ?? {},
  });
}
