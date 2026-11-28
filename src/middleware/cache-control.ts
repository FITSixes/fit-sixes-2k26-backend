import type { FastifyInstance } from 'fastify';

const NO_STORE_PREFIXES = [
  '/api/v1/auth',
  '/api/v1/admin',
  '/api/v1/teams',
  '/api/v1/payment-slips',
  '/api/v1/health',
  '/api/v1/matches/live/stream',
];

export function registerCacheControlHook(app: FastifyInstance): void {
  app.addHook('onSend', async (request, reply, payload) => {
    if (reply.hasHeader('cache-control')) {
      return payload;
    }

    const urlPath = request.url.split('?')[0] ?? request.url;

    if (NO_STORE_PREFIXES.some((prefix) => urlPath.startsWith(prefix))) {
      reply.header('Cache-Control', 'no-store');
      return payload;
    }

    if (request.method === 'GET' && urlPath.startsWith('/api/v1/public')) {
      reply.header('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    }

    return payload;
  });
}

export function cacheControlHeader(value: string) {
  return async (_request: unknown, reply: { header: (k: string, v: string) => void }) => {
    reply.header('Cache-Control', value);
  };
}
