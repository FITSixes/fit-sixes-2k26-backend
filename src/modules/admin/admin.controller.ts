import type { FastifyReply, FastifyRequest } from 'fastify';
import { ValidationError } from '../../lib/errors.js';
import { created, paginated, success } from '../../lib/response.js';
import type { CreateTeamBody } from '../teams/teams.schemas.js';
import {
  createMediaMetadataSchema,
  createMediaSchema,
  finalizeUploadMultipartSchema,
  finalizeUploadStagingSchema,
  type AdminAnnouncementsQuery,
  type AdminMediaQuery,
  type AdminPartnersQuery,
  type AdminTeamsQuery,
  type AdminUsersQuery,
  type AdminWinnersQuery,
  type AuditLogsQuery,
  type CreateAnnouncementBody,
  type CreatePartnerBody,
  type CreateWinnerBody,
  type DrawMatchIdParams,
  type DrawOpponentBody,
  type PresignMediaBody,
  type PresignUploadBody,
  type ResetDrawQuery,
  type ReviewTeamBody,
  type ReviewTeamChangesBody,
  type TeamIdParams,
  type UpdateAnnouncementBody,
  type UpdateEventConfigBody,
  type UpdateMediaBody,
  type UpdatePartnerBody,
  type UpdateStatBody,
  type UpdateUserPartnerBody,
  type UpdateUserRoleBody,
  type UpdateWinnerBody,
} from './admin.schemas.js';
import { extractAdminActor } from './admin.utils.js';
import {
  createAnnouncement,
  deleteAnnouncement,
  listAdminAnnouncements,
  updateAnnouncement,
} from './announcements.service.js';
import { listAuditLogs } from './audit-logs.service.js';
import { drawOpponent, getDraw, resetDraw, undoDrawMatch } from './draw.service.js';
import {
  drawPlaceForTeam,
  getGroupDraw,
  resetGroupDraw,
  undoDrawPlace,
} from './group-draw.service.js';
import { getAdminEventConfig, updateEventConfig } from './event-config.service.js';
import {
  createMediaFromBuffer,
  createMediaFromStaging,
  deleteMedia,
  listAdminMedia,
  presignMediaUpload,
  updateMedia,
} from './media.service.js';
import {
  createPartner,
  deletePartner,
  listAdminPartners,
  updatePartner,
} from './partners.service.js';
import { listAdminStats, updateStat } from './stats.service.js';
import {
  createAdminTeam,
  getAdminTeamDetail,
  listAdminTeams,
  reviewTeam,
  reviewTeamChanges,
} from './teams-review.service.js';
import {
  finalizeCmsUploadFromBuffer,
  finalizeCmsUploadFromStaging,
  presignCmsAssetUpload,
} from './uploads.service.js';
import { listAdminUsers, updateUserPartner, updateUserRole } from './users.service.js';
import {
  createWinner,
  deleteWinner,
  listAdminWinners,
  updateWinner,
} from './winners.service.js';

async function readMultipartFileAndFields(
  request: FastifyRequest,
): Promise<{ fields: Record<string, unknown>; fileBuffer: Buffer }> {
  const fields: Record<string, unknown> = {};
  let fileBuffer: Buffer | undefined;

  for await (const part of request.parts()) {
    if (part.type === 'file') {
      fileBuffer = await part.toBuffer();
      if (part.file.truncated) {
        throw new ValidationError('Uploaded file exceeds maximum allowed size', [
          { field: 'file', issue: 'FILE_TOO_LARGE', message: 'File exceeded multipart limit' },
        ]);
      }
    } else {
      fields[part.fieldname] = part.value;
    }
  }

  if (!fileBuffer) {
    throw new ValidationError('Image file is required for multipart upload', [
      {
        field: 'file',
        issue: 'REQUIRED',
        message: 'Multipart request must include an image file part',
      },
    ]);
  }

  return { fields, fileBuffer };
}

export async function getEventConfigHandler(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const config = await getAdminEventConfig();
  return success(reply, config);
}

export async function updateEventConfigHandler(
  request: FastifyRequest<{ Body: UpdateEventConfigBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const updated = await updateEventConfig(request.body, actor, request.log);
  return success(reply, updated);
}

export async function reviewTeamChangesHandler(
  request: FastifyRequest<{ Params: TeamIdParams; Body: ReviewTeamChangesBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const team = await reviewTeamChanges(request.params.teamId, request.body, actor);
  return success(reply, team);
}

export async function getDrawHandler(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  return success(reply, await getDraw());
}

export async function drawOpponentHandler(
  request: FastifyRequest<{ Body: DrawOpponentBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  return created(reply, await drawOpponent(request.body.teamId, actor));
}

export async function getGroupDrawHandler(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  return success(reply, await getGroupDraw());
}

export async function createAdminTeamHandler(
  request: FastifyRequest<{ Body: CreateTeamBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  return created(reply, await createAdminTeam(request.body, actor, request.log));
}

export async function drawPlaceHandler(
  request: FastifyRequest<{ Body: DrawOpponentBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  return created(reply, await drawPlaceForTeam(request.body.teamId, actor));
}

export async function undoDrawPlaceHandler(
  request: FastifyRequest<{ Params: TeamIdParams }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  await undoDrawPlace(request.params.teamId, extractAdminActor(request));
  return reply.code(204).send();
}

export async function resetGroupDrawHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  await resetGroupDraw(extractAdminActor(request));
  return reply.code(204).send();
}

export async function undoDrawMatchHandler(
  request: FastifyRequest<{ Params: DrawMatchIdParams }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  await undoDrawMatch(request.params.matchId, extractAdminActor(request));
  return reply.code(204).send();
}

export async function resetDrawHandler(
  request: FastifyRequest<{ Querystring: ResetDrawQuery }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  await resetDraw(request.query.category, extractAdminActor(request));
  return reply.code(204).send();
}

export async function listWinnersHandler(
  request: FastifyRequest<{ Querystring: AdminWinnersQuery }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await listAdminWinners(request.query);
  return paginated(reply, result.items, result.pagination);
}

export async function createWinnerHandler(
  request: FastifyRequest<{ Body: CreateWinnerBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const winner = await createWinner(request.body, actor, request.log);
  return created(reply, winner);
}

export async function updateWinnerHandler(
  request: FastifyRequest<{ Params: { winnerId: string }; Body: UpdateWinnerBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const winner = await updateWinner(request.params.winnerId, request.body, actor, request.log);
  return success(reply, winner);
}

export async function deleteWinnerHandler(
  request: FastifyRequest<{ Params: { winnerId: string } }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  await deleteWinner(request.params.winnerId, actor, request.log);
  return reply.code(204).send();
}

export async function listPartnersHandler(
  request: FastifyRequest<{ Querystring: AdminPartnersQuery }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await listAdminPartners(request.query);
  return paginated(reply, result.items, result.pagination);
}

export async function createPartnerHandler(
  request: FastifyRequest<{ Body: CreatePartnerBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const partner = await createPartner(request.body, actor, request.log);
  return created(reply, partner);
}

export async function updatePartnerHandler(
  request: FastifyRequest<{ Params: { partnerId: string }; Body: UpdatePartnerBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const partner = await updatePartner(request.params.partnerId, request.body, actor, request.log);
  return success(reply, partner);
}

export async function deletePartnerHandler(
  request: FastifyRequest<{ Params: { partnerId: string } }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  await deletePartner(request.params.partnerId, actor, request.log);
  return reply.code(204).send();
}

export async function listMediaHandler(
  request: FastifyRequest<{ Querystring: AdminMediaQuery }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await listAdminMedia(request.query);
  return paginated(reply, result.items, result.pagination);
}

export async function presignMediaHandler(
  request: FastifyRequest<{ Body: PresignMediaBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const presigned = await presignMediaUpload(request.body);
  return success(reply, presigned);
}

export async function createMediaHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);

  if (request.isMultipart()) {
    const { fields, fileBuffer } = await readMultipartFileAndFields(request);
    const metadata = createMediaMetadataSchema.parse(fields);
    const asset = await createMediaFromBuffer(metadata, fileBuffer, actor, request.log);
    return created(reply, asset);
  }

  const body = createMediaSchema.parse(request.body);
  const asset = await createMediaFromStaging(body, actor, request.log);
  return created(reply, asset);
}

export async function presignUploadHandler(
  request: FastifyRequest<{ Body: PresignUploadBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const presigned = await presignCmsAssetUpload(request.body);
  return success(reply, presigned);
}

export async function finalizeUploadHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  if (request.isMultipart()) {
    const { fields, fileBuffer } = await readMultipartFileAndFields(request);
    const metadata = finalizeUploadMultipartSchema.parse(fields);
    const asset = await finalizeCmsUploadFromBuffer(metadata, fileBuffer);
    return created(reply, asset);
  }

  const body = finalizeUploadStagingSchema.parse(request.body);
  const asset = await finalizeCmsUploadFromStaging(body, request.log);
  return created(reply, asset);
}

export async function updateMediaHandler(
  request: FastifyRequest<{ Params: { mediaId: string }; Body: UpdateMediaBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const asset = await updateMedia(request.params.mediaId, request.body, actor, request.log);
  return success(reply, asset);
}

export async function deleteMediaHandler(
  request: FastifyRequest<{ Params: { mediaId: string } }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  await deleteMedia(request.params.mediaId, actor, request.log);
  return reply.code(204).send();
}

export async function listStatsHandler(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const stats = await listAdminStats();
  return success(reply, stats);
}

export async function updateStatHandler(
  request: FastifyRequest<{ Params: { statId: string }; Body: UpdateStatBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const stat = await updateStat(request.params.statId, request.body, actor, request.log);
  return success(reply, stat);
}

export async function listAnnouncementsHandler(
  request: FastifyRequest<{ Querystring: AdminAnnouncementsQuery }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await listAdminAnnouncements(request.query);
  return paginated(reply, result.items, result.pagination);
}

export async function createAnnouncementHandler(
  request: FastifyRequest<{ Body: CreateAnnouncementBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const announcement = await createAnnouncement(request.body, actor, request.log);
  return created(reply, announcement);
}

export async function updateAnnouncementHandler(
  request: FastifyRequest<{ Params: { announcementId: string }; Body: UpdateAnnouncementBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const announcement = await updateAnnouncement(
    request.params.announcementId,
    request.body,
    actor,
    request.log,
  );
  return success(reply, announcement);
}

export async function deleteAnnouncementHandler(
  request: FastifyRequest<{ Params: { announcementId: string } }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  await deleteAnnouncement(request.params.announcementId, actor, request.log);
  return reply.code(204).send();
}

export async function listUsersHandler(
  request: FastifyRequest<{ Querystring: AdminUsersQuery }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await listAdminUsers(request.query);
  return paginated(reply, result.items, result.pagination);
}

export async function updateUserPartnerHandler(
  request: FastifyRequest<{ Params: { userId: string }; Body: UpdateUserPartnerBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const updatedUser = await updateUserPartner(request.params.userId, request.body, actor);
  return success(reply, updatedUser);
}

export async function updateUserRoleHandler(
  request: FastifyRequest<{ Params: { userId: string }; Body: UpdateUserRoleBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const updatedUser = await updateUserRole(request.params.userId, request.body, actor);
  return success(reply, updatedUser);
}

export async function listAuditLogsHandler(
  request: FastifyRequest<{ Querystring: AuditLogsQuery }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await listAuditLogs(request.query);
  return paginated(reply, result.items, result.pagination);
}

export async function listTeamsHandler(
  request: FastifyRequest<{ Querystring: AdminTeamsQuery }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await listAdminTeams(request.query);
  return paginated(reply, result.items, result.pagination);
}

export async function getTeamDetailHandler(
  request: FastifyRequest<{ Params: TeamIdParams }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const team = await getAdminTeamDetail(request.params.teamId);
  return success(reply, team);
}

export async function reviewTeamHandler(
  request: FastifyRequest<{ Params: TeamIdParams; Body: ReviewTeamBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const result = await reviewTeam(request.params.teamId, request.body, actor, request.log);
  return success(reply, result);
}
