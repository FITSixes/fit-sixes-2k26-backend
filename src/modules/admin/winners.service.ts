import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { winners, type Winner } from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { paginatedQuery, parsePagination, parseSortOrder } from '../../lib/pagination.js';
import type { PaginationMeta } from '../../lib/response.js';
import { writeAuditLog } from '../../services/audit.service.js';
import {
  triggerRevalidation,
  type RevalidationLogger,
} from '../../services/revalidation.service.js';
import type {
  AdminWinnersQuery,
  CreateWinnerBody,
  UpdateWinnerBody,
} from './admin.schemas.js';
import { toAuditSnapshot, type AdminActorContext } from './admin.utils.js';

const WINNER_SORT_FIELDS = ['sortOrder', 'editionYear', 'teamName', 'createdAt'] as const;

const WINNER_SORT_COLUMNS = {
  sortOrder: winners.sortOrder,
  editionYear: winners.editionYear,
  teamName: winners.teamName,
  createdAt: winners.createdAt,
} as const;

/**
 * Returns a paginated list of winners (including unpublished) for admin management.
 */
export async function listAdminWinners(
  query: AdminWinnersQuery,
): Promise<{ items: Winner[]; pagination: PaginationMeta }> {
  const conditions: SQL[] = [];

  if (query.year !== undefined) {
    conditions.push(eq(winners.editionYear, query.year));
  }
  if (query.division !== undefined) {
    conditions.push(eq(winners.division, query.division));
  }
  if (query.isPublished !== undefined) {
    conditions.push(eq(winners.isPublished, query.isPublished));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const { page, limit } = parsePagination({ page: query.page, limit: query.limit });
  const { field, direction } = parseSortOrder(query.sort, WINNER_SORT_FIELDS, 'sortOrder', 'asc');
  const sortColumn = WINNER_SORT_COLUMNS[field];
  const primaryOrder = direction === 'asc' ? asc(sortColumn) : desc(sortColumn);

  return paginatedQuery({
    page,
    limit,
    fetchItems: ({ limit: pageLimit, offset }) =>
      db
        .select()
        .from(winners)
        .where(whereClause)
        .orderBy(primaryOrder, desc(winners.editionYear))
        .limit(pageLimit)
        .offset(offset),
    fetchCount: async () => {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(winners)
        .where(whereClause);
      return row?.count ?? 0;
    },
  });
}

export async function createWinner(
  input: CreateWinnerBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<Winner> {
  const [created] = await db
    .insert(winners)
    .values({
      editionYear: input.editionYear,
      division: input.division,
      title: input.title,
      teamName: input.teamName,
      runnerUpTeamName: input.runnerUpTeamName ?? null,
      imageUrl: input.imageUrl,
      sortOrder: input.sortOrder,
      isPublished: input.isPublished,
    })
    .returning();

  if (!created) {
    throw new Error('Failed to create winner record');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'WINNER_CREATED',
    entityType: 'winner',
    entityId: created.id,
    afterState: toAuditSnapshot(created),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'winners'], { logger });

  return created;
}

export async function updateWinner(
  winnerId: string,
  input: UpdateWinnerBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<Winner> {
  const [before] = await db.select().from(winners).where(eq(winners.id, winnerId)).limit(1);
  if (!before) {
    throw new NotFoundError('Winner not found');
  }

  const updateValues: Partial<typeof winners.$inferInsert> = {
    ...(input.editionYear !== undefined ? { editionYear: input.editionYear } : {}),
    ...(input.division !== undefined ? { division: input.division } : {}),
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.teamName !== undefined ? { teamName: input.teamName } : {}),
    ...(input.runnerUpTeamName !== undefined
      ? { runnerUpTeamName: input.runnerUpTeamName }
      : {}),
    ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
  };

  const [updated] =
    Object.keys(updateValues).length > 0
      ? await db.update(winners).set(updateValues).where(eq(winners.id, winnerId)).returning()
      : [before];

  if (!updated) {
    throw new NotFoundError('Winner not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'WINNER_UPDATED',
    entityType: 'winner',
    entityId: winnerId,
    beforeState: toAuditSnapshot(before),
    afterState: toAuditSnapshot(updated),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'winners'], { logger });

  return updated;
}

export async function deleteWinner(
  winnerId: string,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<void> {
  const [deleted] = await db
    .delete(winners)
    .where(eq(winners.id, winnerId))
    .returning();

  if (!deleted) {
    throw new NotFoundError('Winner not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'WINNER_DELETED',
    entityType: 'winner',
    entityId: winnerId,
    beforeState: toAuditSnapshot(deleted),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'winners'], { logger });
}
