import { isIP } from 'node:net';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthError, ValidationError } from '../../lib/errors.js';
import { created, success } from '../../lib/response.js';
import {
  attachSlipMetadataSchema,
  attachSlipSchema,
  type ChangePlanRegistrationBody,
  type CreatePlanRegistrationBody,
  type CreateTeamBody,
  type PresignSlipBody,
  type PutPlayersBody,
  type SlipIdParams,
  type TeamIdParams,
  type UpdateTeamBody,
} from './teams.schemas.js';
import {
  attachPaymentSlipFromBuffer,
  attachPaymentSlipFromStaging,
  getSlipDownloadUrl,
  presignPaymentSlip,
} from './slips.service.js';
import {
  changePlanRegistration,
  createPlanRegistration,
  createTeam,
  getTeamById,
  listMyTeams,
  listTeamAnnouncements,
  replaceSquad,
  submitTeam,
  updateTeam,
  withdrawTeam,
  type TeamActor,
} from './teams.service.js';

export function normalizeRequestIp(ip?: string | null): string | null {
  if (!ip) {
    return null;
  }
  const trimmed = ip.trim().replace(/^::ffff:/, '');
  return isIP(trimmed) !== 0 ? trimmed : null;
}

export function extractTeamActor(request: FastifyRequest): TeamActor {
  if (!request.user) {
    throw new AuthError('Authentication required', 'UNAUTHORIZED');
  }

  return {
    userId: request.user.id,
    role: request.user.role,
    ipAddress: normalizeRequestIp(request.ip),
  };
}

export async function listMyTeamsHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const myTeams = await listMyTeams(actor.userId);
  return success(reply, myTeams);
}

export async function listTeamAnnouncementsHandler(
  _request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const items = await listTeamAnnouncements();
  return success(reply, items);
}

export async function createTeamHandler(
  request: FastifyRequest<{ Body: CreateTeamBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const team = await createTeam(actor.userId, request.body, actor.role);
  return created(reply, team);
}

export async function createPlanRegistrationHandler(
  request: FastifyRequest<{ Body: CreatePlanRegistrationBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const registration = await createPlanRegistration(actor.userId, request.body);
  return created(reply, registration);
}

export async function changePlanRegistrationHandler(
  request: FastifyRequest<{ Body: ChangePlanRegistrationBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const change = await changePlanRegistration(actor.userId, request.body, actor.ipAddress ?? null);
  return success(reply, change);
}

export async function getTeamByIdHandler(
  request: FastifyRequest<{ Params: TeamIdParams }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const team = await getTeamById(request.params.teamId, actor);
  return success(reply, team);
}

export async function updateTeamHandler(
  request: FastifyRequest<{ Params: TeamIdParams; Body: UpdateTeamBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const team = await updateTeam(request.params.teamId, actor.userId, actor.role, request.body);
  return success(reply, team);
}

export async function replaceSquadHandler(
  request: FastifyRequest<{ Params: TeamIdParams; Body: PutPlayersBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const result = await replaceSquad(
    request.params.teamId,
    actor.userId,
    actor.role,
    request.body.players,
  );
  return success(reply, result);
}

export async function presignSlipHandler(
  request: FastifyRequest<{ Params: TeamIdParams; Body: PresignSlipBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const result = await presignPaymentSlip(request.params.teamId, actor, request.body);
  return success(reply, result);
}

export async function attachSlipHandler(
  request: FastifyRequest<{ Params: TeamIdParams }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);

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
      throw new ValidationError('Payment slip file is required for multipart upload', [
        {
          field: 'file',
          issue: 'REQUIRED',
          message: 'Multipart request must include a payment slip file part',
        },
      ]);
    }

    const metadata = attachSlipMetadataSchema.parse(fields);
    const slip = await attachPaymentSlipFromBuffer(
      request.params.teamId,
      actor,
      metadata,
      fileBuffer,
    );
    return created(reply, slip);
  }

  const body = attachSlipSchema.parse(request.body);
  const slip = await attachPaymentSlipFromStaging(
    request.params.teamId,
    actor,
    body,
    request.log,
  );
  return created(reply, slip);
}

export async function submitTeamHandler(
  request: FastifyRequest<{ Params: TeamIdParams }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const team = await submitTeam(
    request.params.teamId,
    actor.userId,
    actor.ipAddress ?? null,
    actor.role,
  );
  return success(reply, team);
}

export async function withdrawTeamHandler(
  request: FastifyRequest<{ Params: TeamIdParams }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const team = await withdrawTeam(request.params.teamId, actor);
  return success(reply, team);
}

export async function getSlipDownloadUrlHandler(
  request: FastifyRequest<{ Params: SlipIdParams }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const result = await getSlipDownloadUrl(request.params.slipId, actor);
  return success(reply, result);
}
