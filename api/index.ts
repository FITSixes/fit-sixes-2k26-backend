import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

let cachedAppPromise: Promise<FastifyInstance> | null = null;

async function getApp(): Promise<FastifyInstance> {
  if (!cachedAppPromise) {
    cachedAppPromise = buildApp()
      .then(async (app) => {
        await app.ready();
        return app;
      })
      .catch((error: unknown) => {
        cachedAppPromise = null;
        throw error;
      });
  }
  return cachedAppPromise;
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const app = await getApp();
  app.server.emit('request', req, res);
}
