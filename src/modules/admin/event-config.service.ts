import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { eventConfigs, type EventConfig } from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { writeAuditLog } from '../../services/audit.service.js';
import { triggerRevalidation, type RevalidationLogger } from '../../services/revalidation.service.js';
import type { UpdateEventConfigBody } from './admin.schemas.js';
import {
  normalizeAuditIp,
  parseOptionalDate,
  toAuditSnapshot,
  type AdminActorContext,
} from './admin.utils.js';

/**
 * Returns the active event configuration row for admin CMS management.
 */
export async function getAdminEventConfig(): Promise<EventConfig> {
  const [config] = await db
    .select()
    .from(eventConfigs)
    .where(eq(eventConfigs.isActive, true))
    .limit(1);

  if (!config) {
    throw new NotFoundError('Active event configuration not found');
  }

  return config;
}

/**
 * Updates the active event configuration, logs CONFIG_UPDATED with before/after state,
 * and triggers Next.js cache revalidation.
 */
export async function updateEventConfig(
  input: UpdateEventConfigBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<EventConfig> {
  const [existing] = await db
    .select()
    .from(eventConfigs)
    .where(eq(eventConfigs.isActive, true))
    .limit(1);

  if (!existing) {
    throw new NotFoundError('Active event configuration not found');
  }

  const now = new Date();
  const updatePayload: Partial<typeof eventConfigs.$inferInsert> = {
    updatedBy: actor.actorUserId,
    updatedAt: now,
  };

  if (input.eventName !== undefined) updatePayload.eventName = input.eventName;
  if (input.eventStartAt !== undefined) {
    updatePayload.eventStartAt = parseOptionalDate(input.eventStartAt);
  }
  if (input.timezone !== undefined) updatePayload.timezone = input.timezone;
  if (input.heroBadgeText !== undefined) updatePayload.heroBadgeText = input.heroBadgeText;
  if (input.isPreviewMode !== undefined) updatePayload.isPreviewMode = input.isPreviewMode;
  if (input.previewNoticeText !== undefined) {
    updatePayload.previewNoticeText = input.previewNoticeText;
  }
  if (input.registrationOpenAt !== undefined) {
    updatePayload.registrationOpenAt = parseOptionalDate(input.registrationOpenAt);
  }
  if (input.registrationCloseAt !== undefined) {
    updatePayload.registrationCloseAt = parseOptionalDate(input.registrationCloseAt);
  }
  if (input.squadLockAt !== undefined) {
    updatePayload.squadLockAt = parseOptionalDate(input.squadLockAt);
  }
  if (input.partnerSectionLabel !== undefined) {
    updatePayload.partnerSectionLabel = input.partnerSectionLabel;
  }
  if (input.partnerDisplayYear !== undefined) {
    updatePayload.partnerDisplayYear = input.partnerDisplayYear;
  }
  if (input.venueName !== undefined) updatePayload.venueName = input.venueName;
  if (input.venueMapUrl !== undefined) updatePayload.venueMapUrl = input.venueMapUrl;
  if (input.contactEmail !== undefined) updatePayload.contactEmail = input.contactEmail;
  if (input.contactPhone !== undefined) updatePayload.contactPhone = input.contactPhone;
  if (input.divisionsConfig !== undefined) updatePayload.divisionsConfig = input.divisionsConfig;
  if (input.howToRegisterMd !== undefined) updatePayload.howToRegisterMd = input.howToRegisterMd;

  const [updated] = await db
    .update(eventConfigs)
    .set(updatePayload)
    .where(eq(eventConfigs.id, existing.id))
    .returning();

  if (!updated) {
    throw new NotFoundError('Active event configuration not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'CONFIG_UPDATED',
    entityType: 'event_config',
    entityId: updated.id,
    beforeState: toAuditSnapshot(existing),
    afterState: toAuditSnapshot(updated),
    ipAddress: normalizeAuditIp(actor.ipAddress),
  });

  await triggerRevalidation(['landing', 'event-config'], { logger });

  return updated;
}
