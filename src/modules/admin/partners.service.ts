import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { partners, type Partner } from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { writeAuditLog } from '../../services/audit.service.js';
import {
  triggerRevalidation,
  type RevalidationLogger,
} from '../../services/revalidation.service.js';
import type { CreatePartnerBody, UpdatePartnerBody } from './admin.schemas.js';
import { toAuditSnapshot, type AdminActorContext } from './admin.utils.js';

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
