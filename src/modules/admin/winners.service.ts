import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { winners, type Winner } from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { writeAuditLog } from '../../services/audit.service.js';
import {
  triggerRevalidation,
  type RevalidationLogger,
} from '../../services/revalidation.service.js';
import type { CreateWinnerBody, UpdateWinnerBody } from './admin.schemas.js';
import { toAuditSnapshot, type AdminActorContext } from './admin.utils.js';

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
