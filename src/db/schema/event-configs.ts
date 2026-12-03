import { sql } from 'drizzle-orm';
import {
  boolean,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';

export interface DivisionRuleConfig {
  enabled: boolean;
  label: string;
  feeAmountLkr: number;
  maxTeams: number;
  minSquadSize: number;
  maxSquadSize: number;
  oversPerInnings: number;
  allowWaitlist?: boolean;
}

export type DivisionKey =
  | 'MENS_INDUSTRY'
  | 'WOMENS_INDUSTRY'
  | 'MENS_UNIVERSITY'
  | 'WOMENS_UNIVERSITY';

export type DivisionsConfig = Partial<Record<DivisionKey, DivisionRuleConfig>>;

export const eventConfigs = pgTable(
  'event_configs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    editionYear: smallint('edition_year').notNull().unique(),
    eventName: varchar('event_name', { length: 120 }).notNull(),
    eventStartAt: timestamp('event_start_at', { withTimezone: true, mode: 'date' }),
    timezone: varchar('timezone', { length: 40 }).notNull().default('Asia/Colombo'),
    heroBadgeText: varchar('hero_badge_text', { length: 80 })
      .notNull()
      .default('Date announcing soon'),
    isPreviewMode: boolean('is_preview_mode').notNull().default(false),
    previewNoticeText: varchar('preview_notice_text', { length: 120 })
      .notNull()
      .default('Design preview, not the live site'),
    registrationOpenAt: timestamp('registration_open_at', { withTimezone: true, mode: 'date' }),
    registrationCloseAt: timestamp('registration_close_at', { withTimezone: true, mode: 'date' }),
    squadLockAt: timestamp('squad_lock_at', { withTimezone: true, mode: 'date' }),
    partnerSectionLabel: varchar('partner_section_label', { length: 80 })
      .notNull()
      .default('Our 2026 partners'),
    partnerDisplayYear: smallint('partner_display_year').notNull().default(2026),
    venueName: varchar('venue_name', { length: 160 }),
    venueMapUrl: text('venue_map_url'),
    contactEmail: varchar('contact_email', { length: 255 }),
    contactPhone: varchar('contact_phone', { length: 30 }),
    divisionsConfig: jsonb('divisions_config').$type<DivisionsConfig>().notNull(),
    howToRegisterMd: text('how_to_register_md').notNull().default(''),
    isActive: boolean('is_active').notNull().default(true),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('event_configs_active_uidx')
      .on(table.isActive)
      .where(sql`${table.isActive} = true`),
  ],
);

export type EventConfig = typeof eventConfigs.$inferSelect;
export type NewEventConfig = typeof eventConfigs.$inferInsert;
