import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { RATE_LIMIT_PRESETS } from '../config/constants.js';
import { env } from '../config/env.js';

export async function registerRateLimitPlugin(app: FastifyInstance): Promise<void> {
  let redisClient: Redis | undefined;

  if (env.REDIS_URL && env.NODE_ENV !== 'test') {
    redisClient = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: false,
      lazyConnect: true,
    });

    redisClient.on('error', (err) => {
      app.log.warn({ err }, 'Redis rate-limit client error');
    });

    app.addHook('onClose', async () => {
      await redisClient?.quit();
    });
  }

  await app.register(rateLimit, {
    global: true,
    max: RATE_LIMIT_PRESETS.PUBLIC_READ.max,
    timeWindow: RATE_LIMIT_PRESETS.PUBLIC_READ.timeWindow,
    redis: redisClient,
    addHeadersOnExceeding: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true,
    },
    errorResponseBuilder: (request, context) => ({
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: `Rate limit exceeded. Retry in ${Math.ceil(context.ttl / 1000)} seconds.`,
        requestId: request.requestId,
      },
    }),
  });
}
