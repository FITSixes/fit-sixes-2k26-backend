ALTER TABLE "teams" ADD COLUMN "registration_group_id" uuid;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "registration_plan" varchar(32);--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "plan_total_lkr" integer;