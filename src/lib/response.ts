import type { FastifyReply } from 'fastify';

export interface ResponseMeta {
  requestId: string;
  timestamp: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface SuccessResponse<T> {
  data: T;
  meta: ResponseMeta;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: PaginationMeta;
  meta: ResponseMeta;
}

function buildMeta(requestId: string): ResponseMeta {
  return {
    requestId,
    timestamp: new Date().toISOString(),
  };
}

export function buildSuccessBody<T>(data: T, requestId: string): SuccessResponse<T> {
  return {
    data,
    meta: buildMeta(requestId),
  };
}

export function buildPaginatedBody<T>(
  data: T[],
  pagination: PaginationMeta,
  requestId: string,
): PaginatedResponse<T> {
  return {
    data,
    pagination,
    meta: buildMeta(requestId),
  };
}

export function success<T>(reply: FastifyReply, data: T, statusCode = 200): FastifyReply {
  return reply.code(statusCode).send(buildSuccessBody(data, reply.request.requestId));
}

export function created<T>(reply: FastifyReply, data: T): FastifyReply {
  return success(reply, data, 201);
}

export function paginated<T>(
  reply: FastifyReply,
  data: T[],
  pagination: PaginationMeta,
): FastifyReply {
  return reply.code(200).send(buildPaginatedBody(data, pagination, reply.request.requestId));
}
