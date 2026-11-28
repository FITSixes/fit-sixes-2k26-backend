import type { FastifyReply, FastifyRequest } from 'fastify';
import { ValidationError } from '../../lib/errors.js';
import { created, paginated, success } from '../../lib/response.js';
import {
  createMediaMetadataSchema,
  createMediaSchema,
  type AdminTeamsQuery,
  type AuditLogsQuery,
  type CreateAnnouncementBody,
  type CreatePartnerBody,
  type CreateWinnerBody,
  type PresignMediaBody,
  type ReviewTeamBody,
  type TeamIdParams,
  type UpdateAnnouncementBody,
  type UpdateEventConfigBody,
  type UpdateMediaBody,
  type UpdatePartnerBody,
  type UpdateStatBody,
  type UpdateUserRoleBody,
  type UpdateWinnerBody,
} from './admin.schemas.js';
import { extractAdminActor } from './admin.utils.js';
import {
  createAnnouncement,
  deleteAnnouncement,
  updateAnnouncement,
} from './announcements.service.js';
import { listAuditLogs } from './audit-logs.service.js';
import { updateEventConfig } from './event-config.service.js';
import {
  createMediaFromBuffer,
  createMediaFromStaging,
  deleteMedia,
  presignMediaUpload,
  updateMedia,
} from './media.service.js';
import { createPartner, deletePartner, updatePartner } from './partners.service.js';
import { updateStat } from './stats.service.js';
import {
  getAdminTeamDetail,
  listAdminTeams,
  reviewTeam,
} from './teams-review.service.js';
import { updateUserRole } from './users.service.js';
import { createWinner, deleteWinner, updateWinner } from './winners.service.js';

export async function updateEventConfigHandler(
  request: FastifyRequest<{ Body: UpdateEventConfigBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const updated = await updateEventConfig(request.body, actor, request.log);
  return success(reply, updated);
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

    const metadata = createMediaMetadataSchema.parse(fields);
    const asset = await createMediaFromBuffer(metadata, fileBuffer, actor, request.log);
    return created(reply, asset);
  }

  const body = createMediaSchema.parse(request.body);
  const asset = await createMediaFromStaging(body, actor, request.log);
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

export async function updateStatHandler(
  request: FastifyRequest<{ Params: { statId: string }; Body: UpdateStatBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractAdminActor(request);
  const stat = await updateStat(request.params.statId, request.body, actor, request.log);
  return success(reply, stat);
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
