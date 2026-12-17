import { pgTable, smallint, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { teams } from './teams.js';
import { users } from './users.js';

/** The place (A1 to D8) that the admin wheel gave a team in the men's knockout draw. */
export const drawPlaces = pgTable(
  'draw_places',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    editionYear: smallint('edition_year').notNull(),
    /** Group letter and position, for example "A1". */
    place: varchar('place', { length: 2 }).notNull(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    drawnBy: uuid('drawn_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('draw_places_edition_place_idx').on(table.editionYear, table.place),
    uniqueIndex('draw_places_team_idx').on(table.teamId),
  ],
);

export type DrawPlace = typeof drawPlaces.$inferSelect;
