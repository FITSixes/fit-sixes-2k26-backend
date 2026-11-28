import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { authenticate } from '../../middleware/authenticate.js';
import { getSlipDownloadUrlHandler } from './teams.controller.js';
import { slipIdParamsSchema } from './teams.schemas.js';

export const paymentSlipsRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.addHook('onRequest', authenticate);

  typedApp.get(
    '/:slipId/download-url',
    {
      schema: {
        params: slipIdParamsSchema,
      },
    },
    getSlipDownloadUrlHandler,
  );
};
