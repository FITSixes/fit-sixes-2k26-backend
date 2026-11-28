import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import {
  createTeamHandler,
  getTeamByIdHandler,
  listMyTeamsHandler,
  replaceSquadHandler,
  updateTeamHandler,
} from './teams.controller.js';
import {
  createTeamSchema,
  putPlayersSchema,
  teamIdParamsSchema,
  updateTeamSchema,
} from './teams.schemas.js';

const captainOrAdminTeamRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.addHook('onRequest', authorize('CAPTAIN', 'ADMIN'));

  typedApp.get('/my', listMyTeamsHandler);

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
