import { isIP } from 'node:net';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthError } from '../../lib/errors.js';
import { created, success } from '../../lib/response.js';
import type {
  CreateTeamBody,
  PutPlayersBody,
  TeamIdParams,
  UpdateTeamBody,
} from './teams.schemas.js';
import {
  createTeam,
  getTeamById,
  listMyTeams,
  replaceSquad,
  updateTeam,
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

export async function createTeamHandler(
  request: FastifyRequest<{ Body: CreateTeamBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const actor = extractTeamActor(request);
  const team = await createTeam(actor.userId, request.body);
  return created(reply, team);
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
