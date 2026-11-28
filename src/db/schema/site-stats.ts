import {
  boolean,
  integer,
  pgTable,
  smallint,
  text,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { statComputedSourceEnum, statModeEnum } from '../enums.js';

export const siteStats = pgTable('site_stats', {
  id: uuid('id').defaultRandom().primaryKey(),
  key: varchar('key', { length: 40 }).notNull().unique(),
  label: varchar('label', { length: 60 }).notNull(),
  manualValue: integer('manual_value').notNull(),
  suffix: varchar('suffix', { length: 8 }).notNull().default('+'),
  backgroundImageUrl: text('background_image_url').notNull(),
  mode: statModeEnum('mode').notNull().default('MANUAL'),
  computedSource: statComputedSourceEnum('computed_source'),
  sortOrder: smallint('sort_order').notNull().default(0),
  isPublished: boolean('is_published').notNull().default(true),
});

export type SiteStat = typeof siteStats.$inferSelect;
export type NewSiteStat = typeof siteStats.$inferInsert;
