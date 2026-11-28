import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import {
  createAnnouncementHandler,
  createMediaHandler,
  createPartnerHandler,
  createWinnerHandler,
  deleteAnnouncementHandler,
  deleteMediaHandler,
  deletePartnerHandler,
  deleteWinnerHandler,
  listAuditLogsHandler,
  presignMediaHandler,
  updateAnnouncementHandler,
  updateEventConfigHandler,
  updateMediaHandler,
  updatePartnerHandler,
  updateStatHandler,
  updateUserRoleHandler,
  updateWinnerHandler,
} from './admin.controller.js';
import {
  announcementIdParamsSchema,
  auditLogsQuerySchema,
  createAnnouncementSchema,
  createPartnerSchema,
  createWinnerSchema,
  mediaIdParamsSchema,
  partnerIdParamsSchema,
  presignMediaSchema,
  statIdParamsSchema,
  updateAnnouncementSchema,
  updateEventConfigSchema,
  updateMediaSchema,
  updatePartnerSchema,
  updateStatSchema,
  updateUserRoleSchema,
  updateWinnerSchema,
  userIdParamsSchema,
  winnerIdParamsSchema,
} from './admin.schemas.js';

const adminOnlyRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.addHook('onRequest', authorize('ADMIN'));

  // Event configuration
  typedApp.put(
    '/event-config',
    {
      schema: {
        body: updateEventConfigSchema,
      },
    },
    updateEventConfigHandler,
  );

  // Winners CRUD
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

  // Site stats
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
};
