import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { auditLogs, type AuditLog } from '../../db/schema/index.js';
import { paginatedQuery, parsePagination } from '../../lib/pagination.js';
import type { PaginationMeta } from '../../lib/response.js';
import type { AuditLogsQuery } from './admin.schemas.js';

export async function listAuditLogs(
  query: AuditLogsQuery,
): Promise<{ items: AuditLog[]; pagination: PaginationMeta }> {
  const conditions: SQL[] = [];

  if (query.actorId !== undefined) {
    conditions.push(eq(auditLogs.actorUserId, query.actorId));
  }
  if (query.entityType !== undefined) {
    conditions.push(eq(auditLogs.entityType, query.entityType));
  }
  if (query.action !== undefined) {
    conditions.push(eq(auditLogs.action, query.action));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const { page, limit } = parsePagination({ page: query.page, limit: query.limit });

  return paginatedQuery({
    page,
    limit,
    fetchItems: ({ limit: pageLimit, offset }) =>
      db
        .select()
        .from(auditLogs)
        .where(whereClause)
        .orderBy(desc(auditLogs.createdAt))
        .limit(pageLimit)
        .offset(offset),
    fetchCount: async () => {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(auditLogs)
        .where(whereClause);
      return row?.count ?? 0;
    },
  });
}
