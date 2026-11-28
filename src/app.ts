import sensible from '@fastify/sensible';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { env } from './config/env.js';
import { generateRequestId } from './lib/request-id.js';
import { registerCacheControlHook } from './middleware/cache-control.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { publicRoutes } from './modules/public/public.routes.js';
import { paymentSlipsRoutes } from './modules/teams/payment-slips.routes.js';
import { teamsRoutes } from './modules/teams/teams.routes.js';
import { registerCookiePlugin } from './plugins/cookie.plugin.js';
import { registerCorsPlugin } from './plugins/cors.plugin.js';
import { registerErrorHandlerPlugin } from './plugins/error-handler.plugin.js';
import { registerHelmetPlugin } from './plugins/helmet.plugin.js';
import { registerMultipartPlugin } from './plugins/multipart.plugin.js';
import { registerRateLimitPlugin } from './plugins/rate-limit.plugin.js';

function createLoggerConfig() {
  if (env.NODE_ENV === 'test' || env.LOG_LEVEL === 'silent') {
    return false;
  }

  if (env.NODE_ENV === 'development') {
    return {
      level: env.LOG_LEVEL,
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      },
    };
  }

  return {
    level: env.LOG_LEVEL,
  };
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: true,
    logger: createLoggerConfig(),
    genReqId: () => generateRequestId(),
    requestIdHeader: 'x-request-id',
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook('onRequest', async (request) => {
    request.requestId = request.id;
  });

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Request-Id', request.requestId);
    return payload;
  });

  await app.register(sensible);
  await registerCorsPlugin(app);
  await registerHelmetPlugin(app);
  await registerCookiePlugin(app);
  await registerMultipartPlugin(app);
  await registerRateLimitPlugin(app);
  registerCacheControlHook(app);
  registerErrorHandlerPlugin(app);

  await app.register(healthRoutes, { prefix: '/api/v1/health' });
  await app.register(authRoutes, { prefix: '/api/v1/auth' });
  await app.register(publicRoutes, { prefix: '/api/v1/public' });
  await app.register(teamsRoutes, { prefix: '/api/v1/teams' });
  await app.register(paymentSlipsRoutes, { prefix: '/api/v1/payment-slips' });
  await app.register(adminRoutes, { prefix: '/api/v1/admin' });

  return app;
}
