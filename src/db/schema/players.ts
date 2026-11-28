import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  pgTable,
  smallint,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { identifierTypeEnum, playerRoleEnum } from '../enums.js';
import { teams } from './teams.js';

export const players = pgTable(
  'players',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    fullName: varchar('full_name', { length: 120 }).notNull(),
    role: playerRoleEnum('role').notNull(),
    isCaptain: boolean('is_captain').notNull().default(false),
    isSubstitute: boolean('is_substitute').notNull().default(false),
    identifierType: identifierTypeEnum('identifier_type').notNull(),
    identifierNumber: varchar('identifier_number', { length: 40 }).notNull(),
    jerseyNumber: smallint('jersey_number'),
    tshirtSize: varchar('tshirt_size', { length: 8 }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('players_team_id_idx').on(table.teamId),
    index('players_identifier_number_idx').on(table.identifierNumber),
  ],
);

export const playersRelations = relations(players, ({ one }) => ({
  team: one(teams, {
    fields: [players.teamId],
    references: [teams.id],
  }),
}));

export type Player = typeof players.$inferSelect;
export type NewPlayer = typeof players.$inferInsert;
