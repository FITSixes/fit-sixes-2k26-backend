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

export const winners = pgTable(
  'winners',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    editionYear: smallint('edition_year').notNull(),
    division: varchar('division', { length: 30 }).notNull(),
    title: varchar('title', { length: 100 }).notNull(),
    teamName: varchar('team_name', { length: 120 }).notNull(),
    runnerUpTeamName: varchar('runner_up_team_name', { length: 120 }),
    imageUrl: text('image_url').notNull(),
    sortOrder: smallint('sort_order').notNull().default(0),
    isPublished: boolean('is_published').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('winners_published_sort_year_idx').on(
      table.isPublished,
      table.sortOrder,
      table.editionYear,
    ),
  ],
);

export type Winner = typeof winners.$inferSelect;
export type NewWinner = typeof winners.$inferInsert;
