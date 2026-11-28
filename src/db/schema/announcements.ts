import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { announcementAudienceEnum, announcementSeverityEnum } from '../enums.js';
import { users } from './users.js';

export const announcements = pgTable(
  'announcements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: varchar('title', { length: 140 }).notNull(),
    body: text('body').notNull(),
    severity: announcementSeverityEnum('severity').notNull().default('INFO'),
    targetAudience: announcementAudienceEnum('target_audience').notNull().default('ALL'),
    isPinned: boolean('is_pinned').notNull().default(false),
    publishedAt: timestamp('published_at', { withTimezone: true, mode: 'date' }),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('announcements_published_pinned_expires_idx').on(
      table.publishedAt,
      table.isPinned,
      table.expiresAt,
    ),
  ],
);

export type Announcement = typeof announcements.$inferSelect;
export type NewAnnouncement = typeof announcements.$inferInsert;
