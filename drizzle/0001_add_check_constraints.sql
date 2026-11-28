ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_gallery_column_check" CHECK ("gallery_column" IN (1, 2, 3));--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_tier_check" CHECK ("tier" IN ('PLATINUM', 'GOLD', 'SILVER', 'BRONZE', 'MEDIA', 'OTHER'));--> statement-breakpoint
ALTER TABLE "winners" ADD CONSTRAINT "winners_division_check" CHECK ("division" IN ('MENS', 'WOMENS'));
