import type { FastifyPluginAsync } from 'fastify';
import { pingDatabase } from '../../db/index.js';
import { success } from '../../lib/response.js';

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/', async (request, reply) => {
    try {
      await pingDatabase();
      return success(reply, {
        status: 'ok',
        db: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      request.log.error(
        { err: error, requestId: request.requestId },
        'Health check DB probe failed',
      );
      return reply.code(503).send({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Database connectivity check failed',
          requestId: request.requestId,
        },
      });
    }
  });
};
