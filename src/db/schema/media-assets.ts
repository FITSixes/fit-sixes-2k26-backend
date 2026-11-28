import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    editionYear: smallint('edition_year').notNull().default(2026),
    imageUrl: text('image_url').notNull(),
    altText: varchar('alt_text', { length: 180 }).notNull(),
    caption: varchar('caption', { length: 300 }),
    galleryColumn: smallint('gallery_column').notNull(),
    galleryOrder: smallint('gallery_order').notNull().default(0),
    showInRing: boolean('show_in_ring').notNull().default(false),
    ringOrder: smallint('ring_order'),
    width: integer('width'),
    height: integer('height'),
    isPublished: boolean('is_published').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('media_assets_published_col_order_idx').on(
      table.isPublished,
      table.galleryColumn,
      table.galleryOrder,
    ),
    index('media_assets_ring_order_idx')
      .on(table.ringOrder)
      .where(sql`${table.isPublished} = true AND ${table.showInRing} = true`),
  ],
);

export type MediaAsset = typeof mediaAssets.$inferSelect;
export type NewMediaAsset = typeof mediaAssets.$inferInsert;
