import type { FastifyReply, FastifyRequest } from 'fastify';
import { paginated, success } from '../../lib/response.js';
import type {
  PublicAnnouncementsQuery,
  PublicMediaQuery,
  PublicPartnersQuery,
  PublicWinnersQuery,
} from './public.schemas.js';
import {
  getAnnouncements,
  getEventConfig,
  getHowToRegister,
  getLandingData,
  getMedia,
  getPartners,
  getWinners,
} from './public.service.js';

export async function getLandingHandler(_request: FastifyRequest, reply: FastifyReply) {
  const data = await getLandingData();
  return success(reply, data);
}

export async function getEventConfigHandler(_request: FastifyRequest, reply: FastifyReply) {
  const data = await getEventConfig();
  return success(reply, data);
}

export async function getHowToRegisterHandler(_request: FastifyRequest, reply: FastifyReply) {
  const data = await getHowToRegister();
  return success(reply, data);
}

export async function getWinnersHandler(
  request: FastifyRequest<{ Querystring: PublicWinnersQuery }>,
  reply: FastifyReply,
) {
  const result = await getWinners(request.query);
  return paginated(reply, result.items, result.pagination);
}

export async function getPartnersHandler(
  request: FastifyRequest<{ Querystring: PublicPartnersQuery }>,
  reply: FastifyReply,
) {
  const data = await getPartners(request.query);
  return success(reply, data);
}

export async function getMediaHandler(
  request: FastifyRequest<{ Querystring: PublicMediaQuery }>,
  reply: FastifyReply,
) {
  const data = await getMedia(request.query);
  return success(reply, data);
}

export async function getAnnouncementsHandler(
  request: FastifyRequest<{ Querystring: PublicAnnouncementsQuery }>,
  reply: FastifyReply,
) {
  const data = await getAnnouncements(request.query);
  return success(reply, data);
}
