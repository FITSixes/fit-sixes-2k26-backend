import { pgTable, smallint, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { divisionEnum } from '../enums.js';
import { teams } from './teams.js';
import { users } from './users.js';

/** One pair of teams drawn against each other with the admin draw wheel. */
export const drawMatches = pgTable(
  'draw_matches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    editionYear: smallint('edition_year').notNull(),
    division: divisionEnum('division').notNull(),
    /** The team the admin selected. */
    teamAId: uuid('team_a_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    /** The opponent the wheel picked. */
    teamBId: uuid('team_b_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    drawnBy: uuid('drawn_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('draw_matches_team_a_idx').on(table.teamAId),
    uniqueIndex('draw_matches_team_b_idx').on(table.teamBId),
  ],
);

export type DrawMatch = typeof drawMatches.$inferSelect;
