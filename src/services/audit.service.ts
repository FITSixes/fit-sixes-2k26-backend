import { db, type Database, type TransactionDatabase } from '../db/index.js';
import { auditLogs, type AuditLog } from '../db/schema/audit-logs.js';

export type AuditDbClient = Database | TransactionDatabase;

export interface WriteAuditLogInput {
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  ipAddress?: string | null;
}

export async function writeAuditLog(
  entry: WriteAuditLogInput,
  tx?: AuditDbClient,
): Promise<AuditLog | undefined> {
  const executor = tx ?? db;

  const [created] = await executor
    .insert(auditLogs)
    .values({
      actorUserId: entry.actorUserId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      beforeState: entry.beforeState ?? null,
      afterState: entry.afterState ?? null,
      ipAddress: entry.ipAddress ?? null,
    })
    .returning();

  return created;
}
