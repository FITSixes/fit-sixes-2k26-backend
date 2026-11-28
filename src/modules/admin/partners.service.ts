import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { partners, type Partner } from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { paginatedQuery, parsePagination, parseSortOrder } from '../../lib/pagination.js';
import type { PaginationMeta } from '../../lib/response.js';
import { writeAuditLog } from '../../services/audit.service.js';
import {
  triggerRevalidation,
  type RevalidationLogger,
} from '../../services/revalidation.service.js';
import type {
  AdminPartnersQuery,
  CreatePartnerBody,
  UpdatePartnerBody,
} from './admin.schemas.js';
import { toAuditSnapshot, type AdminActorContext } from './admin.utils.js';

const PARTNER_SORT_FIELDS = ['sortOrder', 'editionYear', 'name', 'tier', 'createdAt'] as const;

const PARTNER_SORT_COLUMNS = {
  sortOrder: partners.sortOrder,
  editionYear: partners.editionYear,
  name: partners.name,
  tier: partners.tier,
  createdAt: partners.createdAt,
} as const;

/**
 * Returns a paginated list of partners (including unpublished) for admin management.
 */
export async function listAdminPartners(
  query: AdminPartnersQuery,
): Promise<{ items: Partner[]; pagination: PaginationMeta }> {
  const conditions: SQL[] = [];

  if (query.year !== undefined) {
    conditions.push(eq(partners.editionYear, query.year));
  }
  if (query.tier !== undefined) {
    conditions.push(eq(partners.tier, query.tier));
  }
  if (query.isPublished !== undefined) {
    conditions.push(eq(partners.isPublished, query.isPublished));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const { page, limit } = parsePagination({ page: query.page, limit: query.limit });
  const { field, direction } = parseSortOrder(query.sort, PARTNER_SORT_FIELDS, 'sortOrder', 'asc');
  const sortColumn = PARTNER_SORT_COLUMNS[field];
  const primaryOrder = direction === 'asc' ? asc(sortColumn) : desc(sortColumn);

  return paginatedQuery({
    page,
    limit,
    fetchItems: ({ limit: pageLimit, offset }) =>
      db
        .select()
        .from(partners)
        .where(whereClause)
        .orderBy(primaryOrder, asc(partners.name))
        .limit(pageLimit)
        .offset(offset),
    fetchCount: async () => {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(partners)
        .where(whereClause);
      return row?.count ?? 0;
    },
  });
}

export async function createPartner(
  input: CreatePartnerBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<Partner> {
  const [created] = await db
    .insert(partners)
    .values({
      editionYear: input.editionYear,
      name: input.name,
      tier: input.tier,
      logoUrl: input.logoUrl,
      websiteUrl: input.websiteUrl ?? null,
      darkBackground: input.darkBackground,
      sortOrder: input.sortOrder,
      isPublished: input.isPublished,
    })
    .returning();

  if (!created) {
    throw new Error('Failed to create partner record');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'PARTNER_CREATED',
    entityType: 'partner',
    entityId: created.id,
    afterState: toAuditSnapshot(created),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'partners'], { logger });

  return created;
}

export async function updatePartner(
  partnerId: string,
  input: UpdatePartnerBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<Partner> {
  const [before] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
  if (!before) {
    throw new NotFoundError('Partner not found');
  }

  const updateValues: Partial<typeof partners.$inferInsert> = {
    ...(input.editionYear !== undefined ? { editionYear: input.editionYear } : {}),
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.tier !== undefined ? { tier: input.tier } : {}),
    ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
    ...(input.websiteUrl !== undefined ? { websiteUrl: input.websiteUrl } : {}),
    ...(input.darkBackground !== undefined ? { darkBackground: input.darkBackground } : {}),
    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
  };

  const [updated] =
    Object.keys(updateValues).length > 0
      ? await db
          .update(partners)
          .set(updateValues)
          .where(eq(partners.id, partnerId))
          .returning()
      : [before];

  if (!updated) {
    throw new NotFoundError('Partner not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'PARTNER_UPDATED',
    entityType: 'partner',
    entityId: partnerId,
    beforeState: toAuditSnapshot(before),
    afterState: toAuditSnapshot(updated),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'partners'], { logger });

  return updated;
}

export async function deletePartner(
  partnerId: string,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<void> {
  const [deleted] = await db
    .delete(partners)
    .where(eq(partners.id, partnerId))
    .returning();

  if (!deleted) {
    throw new NotFoundError('Partner not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'PARTNER_DELETED',
    entityType: 'partner',
    entityId: partnerId,
    beforeState: toAuditSnapshot(deleted),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'partners'], { logger });
}
