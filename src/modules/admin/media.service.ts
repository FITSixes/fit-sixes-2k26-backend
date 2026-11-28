import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { UPLOAD_LIMITS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { db } from '../../db/index.js';
import { mediaAssets, type MediaAsset } from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { paginatedQuery, parsePagination, parseSortOrder } from '../../lib/pagination.js';
import type { PaginationMeta } from '../../lib/response.js';
import { writeAuditLog } from '../../services/audit.service.js';
import { processImage } from '../../services/image.service.js';
import {
  triggerRevalidation,
  type RevalidationLogger,
} from '../../services/revalidation.service.js';
import {
  createStagingUploadUrl,
  deleteObject,
  getObjectBuffer,
  uploadToPublicBucket,
  type StagingUploadUrlResult,
} from '../../services/storage.service.js';
import type {
  AdminMediaQuery,
  CreateMediaBody,
  CreateMediaMetadataBody,
  PresignMediaBody,
  UpdateMediaBody,
} from './admin.schemas.js';
import {
  normalizeStagingKey,
  toAuditSnapshot,
  type AdminActorContext,
} from './admin.utils.js';

const CMS_IMAGE_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/svg+xml',
] as const;

const MEDIA_SORT_FIELDS = [
  'galleryOrder',
  'galleryColumn',
  'ringOrder',
  'editionYear',
  'createdAt',
] as const;

const MEDIA_SORT_COLUMNS = {
  galleryOrder: mediaAssets.galleryOrder,
  galleryColumn: mediaAssets.galleryColumn,
  ringOrder: mediaAssets.ringOrder,
  editionYear: mediaAssets.editionYear,
  createdAt: mediaAssets.createdAt,
} as const;

/**
 * Returns a paginated list of media assets (including unpublished) for admin management.
 */
export async function listAdminMedia(
  query: AdminMediaQuery,
): Promise<{ items: MediaAsset[]; pagination: PaginationMeta }> {
  const conditions: SQL[] = [];

  if (query.year !== undefined) {
    conditions.push(eq(mediaAssets.editionYear, query.year));
  }
  if (query.galleryColumn !== undefined) {
    conditions.push(eq(mediaAssets.galleryColumn, query.galleryColumn));
  }
  if (query.showInRing !== undefined) {
    conditions.push(eq(mediaAssets.showInRing, query.showInRing));
  }
  if (query.isPublished !== undefined) {
    conditions.push(eq(mediaAssets.isPublished, query.isPublished));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const { page, limit } = parsePagination({ page: query.page, limit: query.limit });
  const { field, direction } = parseSortOrder(
    query.sort,
    MEDIA_SORT_FIELDS,
    'galleryOrder',
    'asc',
  );
  const sortColumn = MEDIA_SORT_COLUMNS[field];
  const primaryOrder = direction === 'asc' ? asc(sortColumn) : desc(sortColumn);

  return paginatedQuery({
    page,
    limit,
    fetchItems: ({ limit: pageLimit, offset }) =>
      db
        .select()
        .from(mediaAssets)
        .where(whereClause)
        .orderBy(primaryOrder, asc(mediaAssets.galleryColumn), asc(mediaAssets.createdAt))
        .limit(pageLimit)
        .offset(offset),
    fetchCount: async () => {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(mediaAssets)
        .where(whereClause);
      return row?.count ?? 0;
    },
  });
}

async function persistProcessedMedia(
  metadata: CreateMediaMetadataBody,
  rawBuffer: Buffer,
  maxBytes: number,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<MediaAsset> {
  const processed = await processImage(rawBuffer, {
    allowSvg: true,
    maxBytes,
  });

  const ext = processed.contentType === 'image/svg+xml' ? 'svg' : 'webp';
  const publicKey = `media/${metadata.editionYear}/${nanoid(24)}.${ext}`;
  const imageUrl = await uploadToPublicBucket(publicKey, processed.buffer, processed.contentType);

  const [created] = await db
    .insert(mediaAssets)
    .values({
      editionYear: metadata.editionYear,
      imageUrl,
      altText: metadata.altText,
      caption: metadata.caption ?? null,
      galleryColumn: metadata.galleryColumn,
      galleryOrder: metadata.galleryOrder,
      showInRing: metadata.showInRing,
      ringOrder: metadata.ringOrder ?? null,
      width: processed.width,
      height: processed.height,
      isPublished: metadata.isPublished,
    })
    .returning();

  if (!created) {
    throw new Error('Failed to create media asset record');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'MEDIA_CREATED',
    entityType: 'media_asset',
    entityId: created.id,
    afterState: toAuditSnapshot(created),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'media'], { logger });

  return created;
}

export async function presignMediaUpload(
  input: PresignMediaBody,
): Promise<StagingUploadUrlResult> {
  return createStagingUploadUrl({
    contentType: input.contentType,
    contentLength: input.contentLength,
    keyPrefix: input.keyPrefix ?? 'staging/media',
    maxBytes: UPLOAD_LIMITS.CMS_MAX_BYTES,
    allowedContentTypes: CMS_IMAGE_CONTENT_TYPES,
  });
}

export async function createMediaFromStaging(
  input: CreateMediaBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<MediaAsset> {
  const stagingKey = normalizeStagingKey(input.stagingKey);
  const rawBuffer = await getObjectBuffer(env.R2_PRIVATE_BUCKET, stagingKey);

  const created = await persistProcessedMedia(
    input,
    rawBuffer,
    UPLOAD_LIMITS.CMS_MAX_BYTES,
    actor,
    logger,
  );

  try {
    await deleteObject(env.R2_PRIVATE_BUCKET, stagingKey);
  } catch (err) {
    logger?.warn({ err, stagingKey }, 'Failed to delete staging media object after promotion');
  }

  return created;
}

export async function createMediaFromBuffer(
  metadata: CreateMediaMetadataBody,
  fileBuffer: Buffer,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<MediaAsset> {
  return persistProcessedMedia(
    metadata,
    fileBuffer,
    UPLOAD_LIMITS.MULTIPART_MAX_BYTES,
    actor,
    logger,
  );
}

export async function updateMedia(
  mediaId: string,
  input: UpdateMediaBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<MediaAsset> {
  const [before] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.id, mediaId))
    .limit(1);

  if (!before) {
    throw new NotFoundError('Media asset not found');
  }

  const updateValues: Partial<typeof mediaAssets.$inferInsert> = {
    ...(input.editionYear !== undefined ? { editionYear: input.editionYear } : {}),
    ...(input.altText !== undefined ? { altText: input.altText } : {}),
    ...(input.caption !== undefined ? { caption: input.caption } : {}),
    ...(input.galleryColumn !== undefined ? { galleryColumn: input.galleryColumn } : {}),
    ...(input.galleryOrder !== undefined ? { galleryOrder: input.galleryOrder } : {}),
    ...(input.showInRing !== undefined ? { showInRing: input.showInRing } : {}),
    ...(input.ringOrder !== undefined ? { ringOrder: input.ringOrder } : {}),
    ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
  };

  const [updated] =
    Object.keys(updateValues).length > 0
      ? await db
          .update(mediaAssets)
          .set(updateValues)
          .where(eq(mediaAssets.id, mediaId))
          .returning()
      : [before];

  if (!updated) {
    throw new NotFoundError('Media asset not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'MEDIA_UPDATED',
    entityType: 'media_asset',
    entityId: mediaId,
    beforeState: toAuditSnapshot(before),
    afterState: toAuditSnapshot(updated),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'media'], { logger });

  return updated;
}

export async function deleteMedia(
  mediaId: string,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<void> {
  const [deleted] = await db
    .delete(mediaAssets)
    .where(eq(mediaAssets.id, mediaId))
    .returning();

  if (!deleted) {
    throw new NotFoundError('Media asset not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'MEDIA_DELETED',
    entityType: 'media_asset',
    entityId: mediaId,
    beforeState: toAuditSnapshot(deleted),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'media'], { logger });
}
