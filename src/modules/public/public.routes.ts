import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { RATE_LIMIT_PRESETS } from '../../config/constants.js';
import { cacheControlHeader } from '../../middleware/cache-control.js';
import {
  getAnnouncementsHandler,
  getEventConfigHandler,
  getHowToRegisterHandler,
  getLandingHandler,
  getMediaHandler,
  getPartnersHandler,
  getWinnersHandler,
} from './public.controller.js';
import {
  publicAnnouncementsQuerySchema,
  publicMediaQuerySchema,
  publicPartnersQuerySchema,
  publicWinnersQuerySchema,
} from './public.schemas.js';

const PUBLIC_READ_RATE_LIMIT = {
  rateLimit: {
    max: RATE_LIMIT_PRESETS.PUBLIC_READ.max,
    timeWindow: RATE_LIMIT_PRESETS.PUBLIC_READ.timeWindow,
  },
};

export const publicRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/landing',
    {
      preHandler: [cacheControlHeader('public, s-maxage=60, stale-while-revalidate=300')],
      config: PUBLIC_READ_RATE_LIMIT,
    },
    getLandingHandler,
  );

  typedApp.get(
    '/event-config',
    {
      preHandler: [cacheControlHeader('public, s-maxage=60, stale-while-revalidate=120')],
      config: PUBLIC_READ_RATE_LIMIT,
    },
    getEventConfigHandler,
  );

  typedApp.get(
    '/how-to-register',
    {
      preHandler: [cacheControlHeader('public, s-maxage=300, stale-while-revalidate=600')],
      config: PUBLIC_READ_RATE_LIMIT,
    },
    getHowToRegisterHandler,
  );

  typedApp.get(
    '/winners',
    {
      schema: {
        querystring: publicWinnersQuerySchema,
      },
      preHandler: [cacheControlHeader('public, s-maxage=3600, stale-while-revalidate=86400')],
      config: PUBLIC_READ_RATE_LIMIT,
    },
    getWinnersHandler,
  );

  typedApp.get(
    '/partners',
    {
      schema: {
        querystring: publicPartnersQuerySchema,
      },
      preHandler: [cacheControlHeader('public, s-maxage=3600, stale-while-revalidate=86400')],
      config: PUBLIC_READ_RATE_LIMIT,
    },
    getPartnersHandler,
  );

  typedApp.get(
    '/media',
    {
      schema: {
        querystring: publicMediaQuerySchema,
      },
      preHandler: [cacheControlHeader('public, s-maxage=300, stale-while-revalidate=3600')],
      config: PUBLIC_READ_RATE_LIMIT,
    },
    getMediaHandler,
  );

  typedApp.get(
    '/announcements',
    {
      schema: {
        querystring: publicAnnouncementsQuerySchema,
      },
      preHandler: [cacheControlHeader('public, s-maxage=30, stale-while-revalidate=60')],
      config: PUBLIC_READ_RATE_LIMIT,
    },
    getAnnouncementsHandler,
  );
};
