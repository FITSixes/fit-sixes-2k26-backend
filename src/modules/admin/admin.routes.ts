import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { createTeamSchema } from '../teams/teams.schemas.js';
import {
  createAdminTeamHandler,
  createAnnouncementHandler,
  createMediaHandler,
  createPartnerHandler,
  createWinnerHandler,
  deleteAnnouncementHandler,
  deleteMediaHandler,
  deletePartnerHandler,
  deleteWinnerHandler,
  drawOpponentHandler,
  drawPlaceHandler,
  finalizeUploadHandler,
  getDrawHandler,
  getGroupDrawHandler,
  getEventConfigHandler,
  getTeamDetailHandler,
  listAnnouncementsHandler,
  listAuditLogsHandler,
  listMediaHandler,
  listPartnersHandler,
  listStatsHandler,
  listTeamsHandler,
  listUsersHandler,
  listWinnersHandler,
  presignMediaHandler,
  presignUploadHandler,
  resetDrawHandler,
  resetGroupDrawHandler,
  reviewTeamChangesHandler,
  reviewTeamHandler,
  undoDrawMatchHandler,
  undoDrawPlaceHandler,
  updateAnnouncementHandler,
  updateEventConfigHandler,
  updateMediaHandler,
  updatePartnerHandler,
  updateStatHandler,
  updateUserPartnerHandler,
  updateUserRoleHandler,
  updateWinnerHandler,
} from './admin.controller.js';
import {
  adminAnnouncementsQuerySchema,
  adminMediaQuerySchema,
  adminPartnersQuerySchema,
  adminTeamsQuerySchema,
  adminUsersQuerySchema,
  adminWinnersQuerySchema,
  announcementIdParamsSchema,
  auditLogsQuerySchema,
  createAnnouncementSchema,
  createPartnerSchema,
  createWinnerSchema,
  drawMatchIdParamsSchema,
  drawOpponentSchema,
  mediaIdParamsSchema,
  partnerIdParamsSchema,
  presignMediaSchema,
  presignUploadSchema,
  resetDrawQuerySchema,
  reviewTeamChangesSchema,
  reviewTeamSchema,
  statIdParamsSchema,
  teamIdParamsSchema,
  updateAnnouncementSchema,
  updateEventConfigSchema,
  updateMediaSchema,
  updatePartnerSchema,
  updateStatSchema,
  updateUserPartnerSchema,
  updateUserRoleSchema,
  updateWinnerSchema,
  userIdParamsSchema,
  winnerIdParamsSchema,
} from './admin.schemas.js';

const adminOnlyRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.addHook('onRequest', authorize('ADMIN'));

  typedApp.post('/teams', { schema: { body: createTeamSchema } }, createAdminTeamHandler);

  typedApp.post(
    '/teams/:teamId/changes/review',
    {
      schema: {
        params: teamIdParamsSchema,
        body: reviewTeamChangesSchema,
      },
    },
    reviewTeamChangesHandler,
  );

  // Event configuration
  typedApp.get('/event-config', getEventConfigHandler);

  typedApp.put(
    '/event-config',
    {
      schema: {
        body: updateEventConfigSchema,
      },
    },
    updateEventConfigHandler,
  );

  // Men's knockout draw: the wheel gives each team a place in a group
  typedApp.get('/draw/groups', getGroupDrawHandler);
  typedApp.post('/draw/groups', { schema: { body: drawOpponentSchema } }, drawPlaceHandler);
  typedApp.delete('/draw/groups', resetGroupDrawHandler);
  typedApp.delete(
    '/draw/groups/:teamId',
    { schema: { params: teamIdParamsSchema } },
    undoDrawPlaceHandler,
  );

  // Women's draw: the wheel picks an opponent
  typedApp.get('/draw', getDrawHandler);
  typedApp.post('/draw', { schema: { body: drawOpponentSchema } }, drawOpponentHandler);
  typedApp.delete('/draw', { schema: { querystring: resetDrawQuerySchema } }, resetDrawHandler);
  typedApp.delete(
    '/draw/:matchId',
    { schema: { params: drawMatchIdParamsSchema } },
    undoDrawMatchHandler,
  );

  // Winners CRUD
  typedApp.get(
    '/winners',
    {
      schema: {
        querystring: adminWinnersQuerySchema,
      },
    },
    listWinnersHandler,
  );

  typedApp.post(
    '/winners',
    {
      schema: {
        body: createWinnerSchema,
      },
    },
    createWinnerHandler,
  );

  typedApp.patch(
    '/winners/:winnerId',
    {
      schema: {
        params: winnerIdParamsSchema,
        body: updateWinnerSchema,
      },
    },
    updateWinnerHandler,
  );

  typedApp.delete(
    '/winners/:winnerId',
    {
      schema: {
        params: winnerIdParamsSchema,
      },
    },
    deleteWinnerHandler,
  );

  // Partners CRUD
  typedApp.get(
    '/partners',
    {
      schema: {
        querystring: adminPartnersQuerySchema,
      },
    },
    listPartnersHandler,
  );

  typedApp.post(
    '/partners',
    {
      schema: {
        body: createPartnerSchema,
      },
    },
    createPartnerHandler,
  );

  typedApp.patch(
    '/partners/:partnerId',
    {
      schema: {
        params: partnerIdParamsSchema,
        body: updatePartnerSchema,
      },
    },
    updatePartnerHandler,
  );

  typedApp.delete(
    '/partners/:partnerId',
    {
      schema: {
        params: partnerIdParamsSchema,
      },
    },
    deletePartnerHandler,
  );

  // Media presign + CRUD
  typedApp.get(
    '/media',
    {
      schema: {
        querystring: adminMediaQuerySchema,
      },
    },
    listMediaHandler,
  );

  typedApp.post(
    '/media/presign',
    {
      schema: {
        body: presignMediaSchema,
      },
    },
    presignMediaHandler,
  );

  typedApp.post('/media', createMediaHandler);

  typedApp.patch(
    '/media/:mediaId',
    {
      schema: {
        params: mediaIdParamsSchema,
        body: updateMediaSchema,
      },
    },
    updateMediaHandler,
  );

  typedApp.delete(
    '/media/:mediaId',
    {
      schema: {
        params: mediaIdParamsSchema,
      },
    },
    deleteMediaHandler,
  );

  // General CMS asset uploads (winners, partners, stats)
  typedApp.post(
    '/uploads/presign',
    {
      schema: {
        body: presignUploadSchema,
      },
    },
    presignUploadHandler,
  );

  typedApp.post('/uploads/finalize', finalizeUploadHandler);

  // Site stats
  typedApp.get('/stats', listStatsHandler);

  typedApp.patch(
    '/stats/:statId',
    {
      schema: {
        params: statIdParamsSchema,
        body: updateStatSchema,
      },
    },
    updateStatHandler,
  );

  // User role governance
  typedApp.get(
    '/users',
    {
      schema: {
        querystring: adminUsersQuerySchema,
      },
    },
    listUsersHandler,
  );

  typedApp.patch(
    '/users/:userId/role',
    {
      schema: {
        params: userIdParamsSchema,
        body: updateUserRoleSchema,
      },
    },
    updateUserRoleHandler,
  );

  typedApp.patch(
    '/users/:userId/partner',
    {
      schema: {
        params: userIdParamsSchema,
        body: updateUserPartnerSchema,
      },
    },
    updateUserPartnerHandler,
  );

  // Audit logs
  typedApp.get(
    '/audit-logs',
    {
      schema: {
        querystring: auditLogsQuerySchema,
      },
    },
    listAuditLogsHandler,
  );
};

const announcementAdminRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.addHook('onRequest', authorize('REVIEWER', 'ADMIN'));

  typedApp.get(
    '/announcements',
    {
      schema: {
        querystring: adminAnnouncementsQuerySchema,
      },
    },
    listAnnouncementsHandler,
  );

  typedApp.post(
    '/announcements',
    {
      schema: {
        body: createAnnouncementSchema,
      },
    },
    createAnnouncementHandler,
  );

  typedApp.patch(
    '/announcements/:announcementId',
    {
      schema: {
        params: announcementIdParamsSchema,
        body: updateAnnouncementSchema,
      },
    },
    updateAnnouncementHandler,
  );

  typedApp.delete(
    '/announcements/:announcementId',
    {
      schema: {
        params: announcementIdParamsSchema,
      },
    },
    deleteAnnouncementHandler,
  );
};

const teamReviewRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.addHook('onRequest', authorize('REVIEWER', 'ADMIN'));

  typedApp.get(
    '/teams',
    {
      schema: {
        querystring: adminTeamsQuerySchema,
      },
    },
    listTeamsHandler,
  );

  typedApp.get(
    '/teams/:teamId',
    {
      schema: {
        params: teamIdParamsSchema,
      },
    },
    getTeamDetailHandler,
  );

  typedApp.post(
    '/teams/:teamId/review',
    {
      schema: {
        params: teamIdParamsSchema,
        body: reviewTeamSchema,
      },
    },
    reviewTeamHandler,
  );
};

export const adminRoutes: FastifyPluginAsync = async (app) => {
  // Enforce required authentication and Cache-Control: no-store across all /api/v1/admin/* endpoints.
  // Registering auth/RBAC on onRequest ensures 401/403 precede schema preValidation.
  app.addHook('onRequest', authenticate);
  app.addHook('onSend', async (_request, reply, payload) => {
    if (!reply.hasHeader('cache-control')) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });

  await app.register(adminOnlyRoutes);
  await app.register(announcementAdminRoutes);
  await app.register(teamReviewRoutes);
};
