import { relations } from 'drizzle-orm';

export * from '../enums.js';
export * from './users.js';
export * from './sessions.js';
export * from './email-tokens.js';
export * from './event-configs.js';
export * from './winners.js';
export * from './partners.js';
export * from './media-assets.js';
export * from './site-stats.js';
export * from './announcements.js';
export * from './audit-logs.js';
export * from './teams.js';
export * from './players.js';
export * from './payment-slips.js';
export * from './draw-matches.js';
export * from './draw-places.js';

import { announcements } from './announcements.js';
import { auditLogs } from './audit-logs.js';
import { emailTokens } from './email-tokens.js';
import { eventConfigs } from './event-configs.js';
import { paymentSlips } from './payment-slips.js';
import { sessions } from './sessions.js';
import { teams } from './teams.js';
import { users } from './users.js';

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  emailTokens: many(emailTokens),
  updatedEventConfigs: many(eventConfigs),
  announcements: many(announcements),
  auditLogs: many(auditLogs),
  captainedTeams: many(teams, { relationName: 'teamCaptain' }),
  reviewedTeams: many(teams, { relationName: 'teamReviewer' }),
  uploadedPaymentSlips: many(paymentSlips, { relationName: 'slipUploader' }),
  reviewedPaymentSlips: many(paymentSlips, { relationName: 'slipReviewer' }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const emailTokensRelations = relations(emailTokens, ({ one }) => ({
  user: one(users, {
    fields: [emailTokens.userId],
    references: [users.id],
  }),
}));

export const eventConfigsRelations = relations(eventConfigs, ({ one }) => ({
  updatedByUser: one(users, {
    fields: [eventConfigs.updatedBy],
    references: [users.id],
  }),
}));

export const announcementsRelations = relations(announcements, ({ one }) => ({
  author: one(users, {
    fields: [announcements.createdBy],
    references: [users.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(users, {
    fields: [auditLogs.actorUserId],
    references: [users.id],
  }),
}));
