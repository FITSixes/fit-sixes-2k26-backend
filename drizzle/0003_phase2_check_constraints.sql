ALTER TABLE "teams" ADD CONSTRAINT "teams_fee_amount_lkr_check" CHECK ("fee_amount_lkr" >= 0);--> statement-breakpoint
ALTER TABLE "players" ADD CONSTRAINT "players_tshirt_size_check" CHECK ("tshirt_size" IN ('XS', 'S', 'M', 'L', 'XL', 'XXL'));--> statement-breakpoint
ALTER TABLE "payment_slips" ADD CONSTRAINT "payment_slips_paid_amount_lkr_check" CHECK ("paid_amount_lkr" > 0);
