import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { announcements, type Announcement } from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { paginatedQuery, parsePagination, parseSortOrder } from '../../lib/pagination.js';
import type { PaginationMeta } from '../../lib/response.js';
import { writeAuditLog } from '../../services/audit.service.js';
import {
  triggerRevalidation,
  type RevalidationLogger,
} from '../../services/revalidation.service.js';
import type {
  AdminAnnouncementsQuery,
  CreateAnnouncementBody,
  UpdateAnnouncementBody,
} from './admin.schemas.js';
import { parseOptionalDate, toAuditSnapshot, type AdminActorContext } from './admin.utils.js';

const ANNOUNCEMENT_SORT_FIELDS = [
  'createdAt',
  'publishedAt',
  'expiresAt',
  'isPinned',
  'severity',
  'title',
] as const;

const ANNOUNCEMENT_SORT_COLUMNS = {
  createdAt: announcements.createdAt,
  publishedAt: announcements.publishedAt,
  expiresAt: announcements.expiresAt,
  isPinned: announcements.isPinned,
  severity: announcements.severity,
  title: announcements.title,
} as const;

/**
 * Returns a paginated list of announcements (including unpublished and expired) for reviewers/admins.
 */
export async function listAdminAnnouncements(
  query: AdminAnnouncementsQuery,
): Promise<{ items: Announcement[]; pagination: PaginationMeta }> {
  const conditions: SQL[] = [];

  if (query.targetAudience !== undefined) {
    conditions.push(eq(announcements.targetAudience, query.targetAudience));
  }
  if (query.severity !== undefined) {
    conditions.push(eq(announcements.severity, query.severity));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const { page, limit } = parsePagination({ page: query.page, limit: query.limit });
  const { field, direction } = parseSortOrder(
    query.sort,
    ANNOUNCEMENT_SORT_FIELDS,
    'createdAt',
    'desc',
  );
  const sortColumn = ANNOUNCEMENT_SORT_COLUMNS[field];
  const primaryOrder = direction === 'asc' ? asc(sortColumn) : desc(sortColumn);

  return paginatedQuery({
    page,
    limit,
    fetchItems: ({ limit: pageLimit, offset }) =>
      db
        .select()
        .from(announcements)
        .where(whereClause)
        .orderBy(primaryOrder, desc(announcements.createdAt))
        .limit(pageLimit)
        .offset(offset),
    fetchCount: async () => {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(announcements)
        .where(whereClause);
      return row?.count ?? 0;
    },
  });
}

export async function createAnnouncement(
  input: CreateAnnouncementBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<Announcement> {
  const [created] = await db
    .insert(announcements)
    .values({
      title: input.title,
      body: input.body,
      severity: input.severity,
      targetAudience: input.targetAudience,
      isPinned: input.isPinned,
      publishedAt: parseOptionalDate(input.publishedAt) ?? null,
      expiresAt: parseOptionalDate(input.expiresAt) ?? null,
      createdBy: actor.actorUserId,
    })
    .returning();

  if (!created) {
    throw new Error('Failed to create announcement');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'ANNOUNCEMENT_CREATED',
    entityType: 'announcement',
    entityId: created.id,
    afterState: toAuditSnapshot(created),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'announcements'], { logger });

  return created;
}

export async function updateAnnouncement(
  announcementId: string,
  input: UpdateAnnouncementBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<Announcement> {
  const [before] = await db
    .select()
    .from(announcements)
    .where(eq(announcements.id, announcementId))
    .limit(1);

  if (!before) {
    throw new NotFoundError('Announcement not found');
  }

  const updateValues: Partial<typeof announcements.$inferInsert> = {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.body !== undefined ? { body: input.body } : {}),
    ...(input.severity !== undefined ? { severity: input.severity } : {}),
    ...(input.targetAudience !== undefined ? { targetAudience: input.targetAudience } : {}),
    ...(input.isPinned !== undefined ? { isPinned: input.isPinned } : {}),
    ...(input.publishedAt !== undefined
      ? { publishedAt: parseOptionalDate(input.publishedAt) }
      : {}),
    ...(input.expiresAt !== undefined
      ? { expiresAt: parseOptionalDate(input.expiresAt) }
      : {}),
  };

  const [updated] =
    Object.keys(updateValues).length > 0
      ? await db
          .update(announcements)
          .set(updateValues)
          .where(eq(announcements.id, announcementId))
          .returning()
      : [before];

  if (!updated) {
    throw new NotFoundError('Announcement not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'ANNOUNCEMENT_UPDATED',
    entityType: 'announcement',
    entityId: announcementId,
    beforeState: toAuditSnapshot(before),
    afterState: toAuditSnapshot(updated),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'announcements'], { logger });

  return updated;
}

export async function deleteAnnouncement(
  announcementId: string,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<void> {
  const [deleted] = await db
    .delete(announcements)
    .where(eq(announcements.id, announcementId))
    .returning();

  if (!deleted) {
    throw new NotFoundError('Announcement not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'ANNOUNCEMENT_DELETED',
    entityType: 'announcement',
    entityId: announcementId,
    beforeState: toAuditSnapshot(deleted),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'announcements'], { logger });
}
