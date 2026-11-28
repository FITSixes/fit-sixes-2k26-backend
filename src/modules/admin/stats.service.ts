import { asc, eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { siteStats, type SiteStat } from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { writeAuditLog } from '../../services/audit.service.js';
import {
  triggerRevalidation,
  type RevalidationLogger,
} from '../../services/revalidation.service.js';
import type { UpdateStatBody } from './admin.schemas.js';
import { toAuditSnapshot, type AdminActorContext } from './admin.utils.js';

/**
 * Returns all site stat rows ordered by sortOrder for admin CMS management.
 */
export async function listAdminStats(): Promise<SiteStat[]> {
  return db.select().from(siteStats).orderBy(asc(siteStats.sortOrder), asc(siteStats.key));
}

export async function updateStat(
  statId: string,
  input: UpdateStatBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<SiteStat> {
  const [before] = await db
    .select()
    .from(siteStats)
    .where(eq(siteStats.id, statId))
    .limit(1);

  if (!before) {
    throw new NotFoundError('Site stat not found');
  }

  const updateValues: Partial<typeof siteStats.$inferInsert> = {
    ...(input.label !== undefined ? { label: input.label } : {}),
    ...(input.manualValue !== undefined ? { manualValue: input.manualValue } : {}),
    ...(input.suffix !== undefined ? { suffix: input.suffix } : {}),
    ...(input.backgroundImageUrl !== undefined
      ? { backgroundImageUrl: input.backgroundImageUrl }
      : {}),
    ...(input.mode !== undefined ? { mode: input.mode } : {}),
    ...(input.computedSource !== undefined ? { computedSource: input.computedSource } : {}),
    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
  };

  const [updated] =
    Object.keys(updateValues).length > 0
      ? await db
          .update(siteStats)
          .set(updateValues)
          .where(eq(siteStats.id, statId))
          .returning()
      : [before];

  if (!updated) {
    throw new NotFoundError('Site stat not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'STAT_UPDATED',
    entityType: 'site_stat',
    entityId: statId,
    beforeState: toAuditSnapshot(before),
    afterState: toAuditSnapshot(updated),
    ipAddress: actor.ipAddress,
  });

  await triggerRevalidation(['landing', 'stats'], { logger });

  return updated;
}
