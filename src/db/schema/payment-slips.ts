import { asc, desc, relations } from 'drizzle-orm';
import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { paymentMethodEnum, paymentSlipStatusEnum } from '../enums.js';
import { teams } from './teams.js';
import { users } from './users.js';

export const paymentSlips = pgTable(
  'payment_slips',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    fileKey: text('file_key').notNull(),
    fileMimeType: varchar('file_mime_type', { length: 80 }).notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    bankName: varchar('bank_name', { length: 100 }).notNull(),
    paymentMethod: paymentMethodEnum('payment_method').notNull(),
    referenceNumber: varchar('reference_number', { length: 100 }).notNull(),
    paidAmountLkr: integer('paid_amount_lkr').notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }).notNull(),
    status: paymentSlipStatusEnum('status').notNull().default('PENDING'),
    reviewerNotes: text('reviewer_notes'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('payment_slips_team_created_idx').on(table.teamId, desc(table.createdAt)),
    index('payment_slips_status_created_idx').on(table.status, asc(table.createdAt)),
    index('payment_slips_reference_number_idx').on(table.referenceNumber),
  ],
);

export const paymentSlipsRelations = relations(paymentSlips, ({ one }) => ({
  team: one(teams, {
    fields: [paymentSlips.teamId],
    references: [teams.id],
  }),
  uploadedByUser: one(users, {
    fields: [paymentSlips.uploadedBy],
    references: [users.id],
    relationName: 'slipUploader',
  }),
  reviewedByUser: one(users, {
    fields: [paymentSlips.reviewedBy],
    references: [users.id],
    relationName: 'slipReviewer',
  }),
}));

export type PaymentSlip = typeof paymentSlips.$inferSelect;
export type NewPaymentSlip = typeof paymentSlips.$inferInsert;
