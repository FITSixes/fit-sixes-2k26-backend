import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { RATE_LIMIT_PRESETS } from '../../config/constants.js';
import { RateLimitError } from '../../lib/errors.js';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { requireVerifiedEmail } from '../../middleware/require-verified.js';
import {
  attachSlipHandler,
  changePlanRegistrationHandler,
  createPlanRegistrationHandler,
  createTeamHandler,
  getTeamByIdHandler,
  listMyTeamsHandler,
  listTeamAnnouncementsHandler,
  presignSlipHandler,
  replaceSquadHandler,
  submitTeamHandler,
  updateTeamHandler,
  withdrawTeamHandler,
} from './teams.controller.js';
import {
  changePlanRegistrationSchema,
  createPlanRegistrationSchema,
  createTeamSchema,
  presignSlipSchema,
  putPlayersSchema,
  teamIdParamsSchema,
  updateTeamSchema,
} from './teams.schemas.js';

function slipRateLimitErrorBuilder(_request: FastifyRequest, context: { ttl: number }) {
  const retryAfter = Math.max(1, Math.ceil(context.ttl / 1000));
  return new RateLimitError(
    `Rate limit exceeded. Retry in ${retryAfter} seconds.`,
    retryAfter,
  );
}

const SLIP_UPLOAD_RATE_LIMIT = {
  rateLimit: {
    ...RATE_LIMIT_PRESETS.PAYMENT_SLIP_UPLOAD,
    hook: 'preHandler' as const,
    keyGenerator: (request: FastifyRequest) => request.user?.id ?? request.ip,
    errorResponseBuilder: slipRateLimitErrorBuilder,
  },
};

const verifiedTeamRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.addHook('onRequest', requireVerifiedEmail);

  typedApp.post(
    '/plans',
    {
      schema: {
        body: createPlanRegistrationSchema,
      },
    },
    createPlanRegistrationHandler,
  );

  typedApp.post(
    '/plans/change',
    {
      schema: {
        body: changePlanRegistrationSchema,
      },
    },
    changePlanRegistrationHandler,
  );

  typedApp.post(
    '/:teamId/submit',
    {
      schema: {
        params: teamIdParamsSchema,
      },
    },
    submitTeamHandler,
  );
};

const captainOrAdminTeamRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.addHook('onRequest', authorize('CAPTAIN', 'ADMIN'));

  typedApp.get('/my', listMyTeamsHandler);
  typedApp.get('/announcements', listTeamAnnouncementsHandler);

  typedApp.post(
    '/',
    {
      schema: {
        body: createTeamSchema,
      },
    },
    createTeamHandler,
  );

  typedApp.patch(
    '/:teamId',
    {
      schema: {
        params: teamIdParamsSchema,
        body: updateTeamSchema,
      },
    },
    updateTeamHandler,
  );

  typedApp.put(
    '/:teamId/players',
    {
      schema: {
        params: teamIdParamsSchema,
        body: putPlayersSchema,
      },
    },
    replaceSquadHandler,
  );

  typedApp.post(
    '/:teamId/payment-slips/presign',
    {
      schema: {
        params: teamIdParamsSchema,
        body: presignSlipSchema,
      },
      config: SLIP_UPLOAD_RATE_LIMIT,
    },
    presignSlipHandler,
  );

  typedApp.post(
    '/:teamId/payment-slips',
    {
      schema: {
        params: teamIdParamsSchema,
      },
      config: SLIP_UPLOAD_RATE_LIMIT,
    },
    attachSlipHandler,
  );

  typedApp.post(
    '/:teamId/withdraw',
    {
      schema: {
        params: teamIdParamsSchema,
      },
    },
    withdrawTeamHandler,
  );

  await typedApp.register(verifiedTeamRoutes);
};

export const teamsRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.addHook('onRequest', authenticate);

  await typedApp.register(captainOrAdminTeamRoutes);

  typedApp.get(
    '/:teamId',
    {
      schema: {
        params: teamIdParamsSchema,
      },
    },
    getTeamByIdHandler,
  );
};
