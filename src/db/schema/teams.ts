import { relations, sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { divisionEnum, teamStatusEnum } from '../enums.js';
import { paymentSlips } from './payment-slips.js';
import { players, type NewPlayer } from './players.js';
import { users } from './users.js';

export interface TeamDetailChanges {
  teamName?: string;
  organizationName?: string;
  captainName?: string;
  captainEmail?: string;
  captainPhone?: string;
  viceCaptainPhone?: string | null;
}

/** A captain's edits to an already submitted team, waiting for an admin to accept them. */
export interface PendingTeamChanges {
  /** Only the fields that differ from the team. */
  details?: TeamDetailChanges;
  /** The whole new squad, replacing the current one. */
  players?: Omit<NewPlayer, 'id' | 'teamId' | 'createdAt' | 'updatedAt'>[];
  /** Also identifies this version, so an admin never accepts edits they have not seen. */
  requestedAt: string;
}

export const teams = pgTable(
  'teams',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    editionYear: smallint('edition_year').notNull().default(2026),
    registrationCode: varchar('registration_code', { length: 24 }).unique(),
    captainUserId: uuid('captain_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    division: divisionEnum('division').notNull(),
    teamName: varchar('team_name', { length: 100 }).notNull(),
    organizationName: varchar('organization_name', { length: 150 }).notNull(),
    captainName: varchar('captain_name', { length: 120 }).notNull(),
    captainEmail: varchar('captain_email', { length: 255 }).notNull(),
    captainPhone: varchar('captain_phone', { length: 30 }).notNull(),
    viceCaptainPhone: varchar('vice_captain_phone', { length: 30 }),
    status: teamStatusEnum('status').notNull().default('DRAFT'),
    feeAmountLkr: integer('fee_amount_lkr').notNull(),
    // Set only on teams created together through a registration plan; shared by every team in the plan.
    registrationGroupId: uuid('registration_group_id'),
    registrationPlan: varchar('registration_plan', { length: 32 }),
    planTotalLkr: integer('plan_total_lkr'),
    reviewNotes: text('review_notes'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'date' }),
    pendingChanges: jsonb('pending_changes').$type<PendingTeamChanges>(),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('teams_edition_division_name_uidx')
      .on(table.editionYear, table.division, sql`lower(${table.teamName})`)
      .where(sql`${table.status} <> 'WITHDRAWN'`),
    index('teams_captain_user_id_idx').on(table.captainUserId),
    index('teams_edition_status_division_idx').on(
      table.editionYear,
      table.status,
      table.division,
    ),
  ],
);

export const teamsRelations = relations(teams, ({ one, many }) => ({
  captainUser: one(users, {
    fields: [teams.captainUserId],
    references: [users.id],
    relationName: 'teamCaptain',
  }),
  reviewedByUser: one(users, {
    fields: [teams.reviewedBy],
    references: [users.id],
    relationName: 'teamReviewer',
  }),
  players: many(players),
  paymentSlips: many(paymentSlips),
}));

export type Team = typeof teams.$inferSelect;
export type NewTeam = typeof teams.$inferInsert;
