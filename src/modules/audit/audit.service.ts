import { Prisma, type PrismaClient } from "@prisma/client";
import { createId } from "../../utils/ids";

type AuditDatabase = Prisma.TransactionClient | PrismaClient;

export interface AuditEvent {
  entityType: string;
  entityId: string;
  action: string;
  actorId?: string | null;
  details?: Record<string, unknown>;
}

/** Persist audit data through the caller's transaction when one is available. */
export async function writeAuditLog(db: AuditDatabase, event: AuditEvent): Promise<void> {
  await db.auditLog.create({
    data: {
      id: createId("aud_"),
      entityType: event.entityType,
      entityId: event.entityId,
      action: event.action,
      actorId: event.actorId ?? null,
      detailsJson: event.details ? JSON.stringify(event.details) : null,
    },
  });
}
