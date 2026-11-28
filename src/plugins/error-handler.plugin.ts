import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { ZodError } from 'zod';
import { AppError, RateLimitError, type ErrorDetail } from '../lib/errors.js';

interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: ErrorDetail[];
    requestId: string;
  };
}

function buildErrorPayload(
  requestId: string,
  code: string,
  message: string,
  details?: ErrorDetail[],
): ErrorEnvelope {
  return {
    error: {
      code,
      message,
      ...(details && details.length > 0 ? { details } : {}),
      requestId,
    },
  };
}

export function registerErrorHandlerPlugin(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    return reply
      .code(404)
      .send(
        buildErrorPayload(
          request.requestId,
          'NOT_FOUND',
          `Route ${request.method} ${request.url} not found`,
        ),
      );
  });

  app.setErrorHandler((error: FastifyError | Error, request, reply) => {
    const requestId = request.requestId;

    if (hasZodFastifySchemaValidationErrors(error)) {
      const details: ErrorDetail[] = error.validation.map((issue) => ({
        field: issue.instancePath ? issue.instancePath.replace(/^\//, '').replace(/\//g, '.') : undefined,
        issue: issue.keyword ?? 'INVALID_INPUT',
        message: issue.message,
      }));
      return reply
        .code(400)
        .send(buildErrorPayload(requestId, 'VALIDATION_ERROR', 'Request validation failed', details));
    }

    if (error instanceof ZodError) {
      const details: ErrorDetail[] = error.issues.map((issue) => ({
        field: issue.path.length > 0 ? issue.path.join('.') : undefined,
        issue: issue.code,
        message: issue.message,
      }));
      return reply
        .code(400)
        .send(buildErrorPayload(requestId, 'VALIDATION_ERROR', 'Request validation failed', details));
    }

    if (error instanceof AppError) {
      if (error instanceof RateLimitError && error.retryAfter !== undefined) {
        reply.header('Retry-After', String(error.retryAfter));
      }
      return reply
        .code(error.statusCode)
        .send(buildErrorPayload(requestId, error.code, error.message, error.details));
    }

    const fastifyErr = error as FastifyError;
    if (fastifyErr.statusCode === 429) {
      return reply
        .code(429)
        .send(
          buildErrorPayload(
            requestId,
            'RATE_LIMIT_EXCEEDED',
            fastifyErr.message || 'Too many requests',
          ),
        );
    }

    if (fastifyErr.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply
        .code(413)
        .send(
          buildErrorPayload(
            requestId,
            'PAYLOAD_TOO_LARGE',
            'Uploaded file exceeds the maximum allowed size',
          ),
        );
    }

    if (
      typeof fastifyErr.statusCode === 'number' &&
      fastifyErr.statusCode >= 400 &&
      fastifyErr.statusCode < 500
    ) {
      return reply
        .code(fastifyErr.statusCode)
        .send(
          buildErrorPayload(
            requestId,
            fastifyErr.code || 'BAD_REQUEST',
            fastifyErr.message || 'Bad request',
          ),
        );
    }

    request.log.error({ err: error, requestId }, 'Unhandled internal error');
    return reply
      .code(500)
      .send(
        buildErrorPayload(requestId, 'INTERNAL_ERROR', 'An unexpected internal error occurred'),
      );
  });
}
