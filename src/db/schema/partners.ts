import {
  boolean,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const partners = pgTable(
  'partners',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    editionYear: smallint('edition_year').notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    tier: varchar('tier', { length: 30 }).notNull(),
    logoUrl: text('logo_url').notNull(),
    websiteUrl: text('website_url'),
    darkBackground: boolean('dark_background').notNull().default(false),
    sortOrder: smallint('sort_order').notNull().default(0),
    isPublished: boolean('is_published').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('partners_year_published_sort_idx').on(
      table.editionYear,
      table.isPublished,
      table.sortOrder,
    ),
  ],
);

export type Partner = typeof partners.$inferSelect;
export type NewPartner = typeof partners.$inferInsert;
